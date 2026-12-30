import { createHash, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { link, lstat, rename, rm, stat } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { dirname, join } from "node:path";
import type { Duplex } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { serve } from "@hono/node-server";
import type { HttpBindings } from "@hono/node-server";
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response";
import { Hono } from "hono";
import type { Context } from "hono";
import { askAsAgent, atHome, giveToAgent, HOME, makeFolder } from "./agent.ts";
import { closeBrowser, showTab, takePagePicture, usePage } from "./browser/browser.ts";
import {
  enforceLimits,
  readOutput,
  runningCommands,
  runSetup,
  startCommand,
  stopCommands,
} from "./commands/commands.ts";
import {
  ANSWER_HEADER,
  commandId,
  CONTROL_PORT,
  fileQuery,
  newCommand,
  outputQuery,
  pageAction,
  personQuery,
  problemStatus,
  recordingOwner,
  recordingQuery,
  runId,
  screenAction,
  takeover,
  threadId,
  uploadQuery,
  viewerQuery,
} from "./contract.ts";
import type { ComputerStatus } from "./contract.ts";
import { releaseMouse, useScreen } from "./desktop/desktop.ts";
import { downloading } from "./browser/downloads.ts";
import { asAgentAction, currentDriver, isOverdue } from "./takeover/driver.ts";
import { isProblem, Problem } from "./problem.ts";
import {
  checkOwner,
  currentRecording,
  forgetOldRecording,
  fullRecording,
  readRecording,
} from "./takeover/recording.ts";
import { settings } from "./settings.ts";
import {
  dropRecording,
  endOverdueTakeover,
  handBack,
  startRecording,
  stopRecording,
  takeOver,
} from "./takeover/takeover.ts";
import { acceptViewer, viewerCount } from "./desktop/viewers.ts";

const digest = (value: string) => createHash("sha256").update(value).digest();
const expected = digest("Bearer " + settings.COMPUTER_KEY);
const hasKey = (header: string | undefined) => timingSafeEqual(digest(header ?? ""), expected);

let isAsleep = false;
let openRequests = 0;
let lastUse = Date.now();
let homeBytes: number | null = null;

const isInUse = () =>
  downloading() > 0 ||
  runningCommands() > 0 ||
  viewerCount() > 0 ||
  currentDriver() !== null ||
  openRequests > 0;

function idleSeconds() {
  const now = Date.now();
  if (isInUse()) {
    lastUse = now;
  }
  return Math.max(0, now - lastUse) / 1000;
}

const app = new Hono<{ Bindings: HttpBindings }>();

app.use(async (c, next) => {
  if (!hasKey(c.req.header("authorization"))) {
    return c.body(null, 401);
  }
  c.header(ANSWER_HEADER, "1");
  if (isAsleep) {
    throw new Problem("asleep", "The computer is going to sleep.");
  }
  // Looking at the status and asking for sleep are no use of the computer.
  if (c.req.path !== "/status" && c.req.path !== "/sleep") {
    openRequests += 1;
    c.env.outgoing.once("close", () => {
      openRequests -= 1;
      lastUse = Date.now();
    });
  }
  return await next();
});

app.onError((error, c) => {
  if (isProblem(error)) {
    return c.json({ reason: error.reason, message: error.message }, problemStatus[error.reason]);
  }
  if (error.name === "ZodError" || error.name === "SyntaxError") {
    return c.json({ reason: "invalid", message: error.message }, problemStatus.invalid);
  }
  console.error(error);
  if ("code" in error && error.code === "ENOSPC") {
    const message = "Nothing was done, because the disk of this computer is full.";
    return c.json({ reason: "failed", message }, problemStatus.failed);
  }
  return c.body(null, 500);
});

app.get("/status", (c) =>
  c.json({
    idleSeconds: Math.floor(idleSeconds()),
    homeBytes,
    running: runningCommands(),
    downloads: downloading(),
    viewers: viewerCount(),
    driver: currentDriver(),
    recording: currentRecording(),
  } satisfies ComputerStatus),
);

app.post("/sleep", (c) => {
  if (isInUse()) {
    throw new Problem("busy", "The computer is in use.");
  }
  void goToSleep();
  return c.body(null, 204);
});

const commandOf = (c: Context) => ({
  run: runId.parse(c.req.param("run")),
  id: commandId.parse(c.req.param("id")),
});

app.put("/runs/:run/commands/:id", async (c) =>
  c.json(startCommand(commandOf(c), newCommand.parse(await c.req.json()))),
);

app.get("/runs/:run/commands/:id", async (c) => {
  const { after, wait } = outputQuery.parse(c.req.query());
  return c.json(await readOutput(commandOf(c), after, wait));
});

app.delete("/runs/:run/commands/:id", async (c) => {
  const { run, id } = commandOf(c);
  await stopCommands(run, id);
  return c.body(null, 204);
});

app.delete("/runs/:run/mouse", (c) => {
  releaseMouse(runId.parse(c.req.param("run")));
  return c.body(null, 204);
});

app.delete("/runs/:run", async (c) => {
  const run = runId.parse(c.req.param("run"));
  await stopCommands(run, null);
  releaseMouse(run);
  return c.body(null, 204);
});

app.get("/files", async (c) => {
  const path = atHome(fileQuery.parse(c.req.query()).path);
  const file = await stat(path).catch(() => null);
  if (file?.isDirectory()) {
    throw new Problem("invalid", "This is a folder. Pack it into one file first.");
  }
  if (!file?.isFile()) {
    throw new Problem("not_found", "There is no file at " + path);
  }
  const { outgoing } = c.env;
  outgoing.writeHead(200, {
    [ANSWER_HEADER]: "1",
    "content-type": "application/octet-stream",
    "content-length": file.size,
  });
  // The caller may stop in the middle.
  await pipeline(createReadStream(path), outgoing).catch(console.error);
  return RESPONSE_ALREADY_SENT;
});

/** On the same volume as every file, which gets its name only once it is complete. */
const UPLOADS = join(HOME, ".runhall/uploads");
// Left over after a crash.
await rm(UPLOADS, { recursive: true, force: true });

/** A hard link publishes the whole file only if the name is still free. A retry may find its own bytes. */
async function putOnce(part: string, path: string) {
  try {
    await link(part, path);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) {
      throw error;
    }
    const file = await lstat(path);
    if (file.isFile()) {
      try {
        await askAsAgent(["cmp", "--silent", "--", part, path]);
        return;
      } catch (error) {
        // cmp exits with 1 for different bytes and 2 when it could not compare.
        if (!(error instanceof Error && "code" in error && error.code === 1)) {
          throw new Problem("failed", "Could not compare the existing file at " + path);
        }
      }
    }
    throw new Problem("exists", "A different file already exists at " + path);
  }
}

function writablePath(given: string) {
  const path = atHome(given);
  if (!path.startsWith(HOME + "/")) {
    throw new Problem("invalid", "Files are written into the home folder only.");
  }
  return path;
}

app.put("/files", async (c) => {
  const query = uploadQuery.parse(c.req.query());
  const path = writablePath(query.path);
  makeFolder(UPLOADS);
  const part = join(UPLOADS, crypto.randomUUID());
  try {
    await pipeline(c.env.incoming, createWriteStream(part));
    makeFolder(dirname(path));
    giveToAgent(part);
    if (query.overwrite === "true") {
      await rename(part, path);
    } else {
      await putOnce(part, path);
    }
  } finally {
    await rm(part, { force: true });
  }
  return c.body(null, 204);
});

const isThere = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

app.put("/folders", async (c) => {
  const path = writablePath(fileQuery.parse(c.req.query()).path);
  if (await isThere(path)) {
    return c.body(null, 204);
  }
  makeFolder(UPLOADS);
  const folder = join(UPLOADS, crypto.randomUUID());
  const zip = folder + ".zip";
  try {
    await pipeline(c.env.incoming, createWriteStream(zip));
    giveToAgent(zip);
    makeFolder(folder);
    await askAsAgent(["unzip", "-q", zip, "-d", folder]).catch((error: unknown) => {
      console.error(error);
      throw new Problem("failed", "Could not unpack a folder to " + path);
    });
    makeFolder(dirname(path));
    await rename(folder, path).catch(async (error: unknown) => {
      // The same request came twice at once, and the other one was first.
      if (!(await isThere(path))) {
        throw error;
      }
    });
  } finally {
    await rm(zip, { force: true });
    await rm(folder, { recursive: true, force: true });
  }
  return c.body(null, 204);
});

app.post("/threads/:thread/page", async (c) => {
  const action = pageAction.parse(await c.req.json());
  return c.json(await asAgentAction(() => usePage(threadId.parse(c.req.param("thread")), action)));
});

const picture = (c: Context, image: Buffer) =>
  c.body(new Uint8Array(image), 200, { "content-type": "image/jpeg" });

app.get("/threads/:thread/picture", async (c) =>
  picture(c, await asAgentAction(() => takePagePicture(threadId.parse(c.req.param("thread"))))),
);

app.post("/runs/:run/screen", async (c) => {
  const run = runId.parse(c.req.param("run"));
  const thread = threadId.parse(c.req.query("thread"));
  const action = screenAction.parse(await c.req.json());
  return picture(c, await asAgentAction(() => useScreen(run, action, () => showTab(thread))));
});

app.put("/driver", async (c) => {
  return c.json(await takeOver(takeover.parse(await c.req.json())));
});

app.delete("/driver", async (c) => {
  return c.json(await handBack(personQuery.parse(c.req.query()).person));
});

app.put("/recordings/:id", async (c) => {
  await startRecording(c.req.param("id"), recordingOwner.parse(c.req.query()));
  return c.json(readRecording(c.req.param("id"), 0));
});

app.get("/recordings/:id", (c) =>
  c.json(readRecording(c.req.param("id"), recordingQuery.parse(c.req.query()).after)),
);

app.post("/recordings/:id/stop", async (c) => {
  checkOwner(c.req.param("id"), recordingOwner.parse(c.req.query()));
  await stopRecording(c.req.param("id"));
  return c.json(readRecording(c.req.param("id"), 0));
});

app.delete("/recordings/:id", async (c) => {
  await dropRecording(c.req.param("id"), recordingOwner.parse(c.req.query()));
  return c.body(null, 204);
});

runSetup();
// Run outside the command queue so the first real command still gets any setup warning.
void askAsAgent(["du", "--summarize", "--bytes", HOME])
  .then((output) => {
    homeBytes = Number.parseInt(output, 10);
  })
  .catch(console.error);
const server = serve({ fetch: app.fetch, port: CONTROL_PORT, hostname: "0.0.0.0" });

server.on("upgrade", (request: IncomingMessage, connection: Duplex, head: Buffer) => {
  connection.on("error", () => connection.destroy());
  const { pathname, searchParams } = new URL(request.url ?? "", "http://computer");
  const { data } = viewerQuery.safeParse(Object.fromEntries(searchParams));
  if (
    request.headers.origin !== undefined ||
    !hasKey(request.headers.authorization) ||
    pathname !== "/viewers" ||
    !data ||
    isAsleep
  ) {
    connection.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    return;
  }
  openRequests += 1;
  acceptViewer(data, request, connection, head)
    .catch((error: unknown) => {
      console.error(error);
      connection.destroy();
    })
    .finally(() => {
      openRequests -= 1;
    });
});

/**
 * This process decides about sleep and also receives the commands. A request therefore comes before the
 * decision and is done, or it finds a closed door and the caller wakes the computer again.
 */
async function goToSleep() {
  if (isAsleep) {
    return;
  }
  isAsleep = true;
  const closed = once(server.close(), "close");
  await Promise.race([closeBrowser().catch(() => null), sleep(10_000)]);
  await Promise.race([closed, sleep(1000)]);
  process.exit(0);
}

process.on("SIGTERM", () => void goToSleep());

setInterval(() => {
  enforceLimits();
  if (isOverdue()) {
    endOverdueTakeover().catch(console.error);
  }
  const full = fullRecording();
  if (full !== null) {
    stopRecording(full).catch(console.error);
  }
  forgetOldRecording();
  if (idleSeconds() > settings.SLEEP_AFTER_SECONDS) {
    void goToSleep();
  }
}, 1000);

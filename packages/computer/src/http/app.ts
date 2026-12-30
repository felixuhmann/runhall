import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { HttpBindings } from "@hono/node-server";
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response";
import { Hono } from "hono";
import type { Context } from "hono";
import { takePagePicture, usePage } from "../browser/actions.ts";
import { downloading } from "../browser/downloads.ts";
import { showTab } from "../browser/tabs.ts";
import { readOutput, runningCommands, startCommand, stopCommands } from "../commands/commands.ts";
import {
  ANSWER_HEADER,
  commandId,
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
} from "../contract.ts";
import type { ComputerStatus } from "../contract.ts";
import { releaseMouse, useScreen } from "../desktop/screen.ts";
import { viewerCount } from "../desktop/viewers.ts";
import { findFile, homeSize, putFile, putFolder } from "../files.ts";
import {
  goToSleep,
  idleSeconds,
  isAsleep,
  isInUse,
  noteUse,
  requestBegins,
  requestEnds,
} from "../lifecycle.ts";
import { isProblem, Problem } from "../problem.ts";
import { asAgentAction, currentDriver } from "../takeover/driver.ts";
import { checkOwner, currentRecording, readRecording } from "../takeover/recording.ts";
import {
  dropRecording,
  handBack,
  startRecording,
  stopRecording,
  takeOver,
} from "../takeover/takeover.ts";
import { hasKey } from "./key.ts";

export const app = new Hono<{ Bindings: HttpBindings }>();

app.use(async (c, next) => {
  if (!hasKey(c.req.header("authorization"))) {
    return c.body(null, 401);
  }
  c.header(ANSWER_HEADER, "1");
  if (isAsleep()) {
    throw new Problem("asleep", "The computer is going to sleep.");
  }
  // Looking at the status and asking for sleep are no use of the computer.
  if (c.req.path !== "/status" && c.req.path !== "/sleep") {
    requestBegins();
    c.env.outgoing.once("close", () => {
      requestEnds();
      noteUse();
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
    homeBytes: homeSize(),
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
  const file = await findFile(fileQuery.parse(c.req.query()).path);
  const { outgoing } = c.env;
  outgoing.writeHead(200, {
    [ANSWER_HEADER]: "1",
    "content-type": "application/octet-stream",
    "content-length": file.size,
  });
  // The caller may stop in the middle.
  await pipeline(createReadStream(file.path), outgoing).catch(console.error);
  return RESPONSE_ALREADY_SENT;
});

app.put("/files", async (c) => {
  const { path, overwrite } = uploadQuery.parse(c.req.query());
  await putFile(c.env.incoming, path, overwrite === "true");
  return c.body(null, 204);
});

app.put("/folders", async (c) => {
  await putFolder(c.env.incoming, fileQuery.parse(c.req.query()).path);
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

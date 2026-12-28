import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  DEVICE_CODE_TRIES,
  DEVICE_HEADER,
  endpoints,
  RUNNER_VERSION_HEADER,
  runnerFile,
} from "@company/shared";
import { serve } from "@hono/node-server";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";
import { WebSocket } from "ws";
import { z } from "zod";
import { connect as connectComputer } from "../../runner/src/connect.ts";
import type { Host } from "../../runner/src/host.ts";
import { run } from "../../runner/src/run.ts";
import { createApp } from "../src/controllers/app.ts";
import type { AppOptions } from "../src/controllers/app.ts";
import { screenServer } from "../src/controllers/screen-server.ts";
import { hashToken } from "../src/domain/token.ts";
import {
  browser,
  env,
  found,
  join,
  options,
  outcome,
  person,
  problem,
  startApp,
  unrestricted,
  untilBlocked,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { runner } from "./runner.ts";

/** Tests run at once here, so what they started ends together. */
const cleanups: Array<() => Promise<void> | void> = [];
afterAll(async () => {
  await Promise.all(cleanups.map((clean) => clean()));
});

/** An API with a port of its own. Any number of them share the database, as in a real installation. */
async function listen(overrides: Partial<AppOptions> = {}, port = 0) {
  const { app, endStreams, close } = createApp({ ...options, ...overrides });
  const server = serve({
    hostname: "127.0.0.1",
    port,
    fetch: app.fetch,
    websocket: { server: screenServer() },
  });
  await once(server, "listening");
  const address = z.object({ port: z.number() }).parse(server.address());
  let stopped: Promise<void> | undefined;
  const stop = () => {
    stopped ??= (async () => {
      endStreams();
      server.close();
      await close();
    })();
    return stopped;
  };
  cleanups.push(stop);
  return { app, stop, port: address.port, origin: "http://127.0.0.1:" + address.port };
}
const api = await listen();

/** A computer with a home folder of its own and a service manager that only writes down what it is told. */
async function computer(origin = api.origin) {
  const home = await mkdtemp(resolve(tmpdir(), "runhall-test-"));
  const told: Array<string> = [];
  const host: Host = {
    platform: "macos",
    home,
    data: resolve(home, "data"),
    uid: 501,
    node: process.execPath,
    path: "/usr/bin",
    hasDesktop: false,
    run: (command, args) => {
      told.push([command, ...args].join(" "));
      return Promise.resolve("");
    },
  };
  const off = new AbortController();
  cleanups.push(async () => {
    off.abort();
    await rm(home, { recursive: true, force: true });
  });
  const said: Array<string> = [];
  const say = (line: string) => {
    said.push(line);
  };
  const connected = connectComputer(host, {
    origin,
    name: "Sam’s MacBook",
    program: runner.program,
    opensBrowser: false,
    say,
    signal: off.signal,
    pause: 20,
  });
  // Tests that care about the end wait for it themselves.
  connected.catch(() => undefined);
  const [requestId = "", code = ""] = await vi.waitFor(() => {
    const found = /\/connect\/(\S+)\s+Code\s+(\S+)/u.exec(said.join("\n"));
    if (!found) {
      throw new Error("No code yet");
    }
    return found.slice(1);
  });
  return {
    host,
    told,
    said,
    requestId,
    code,
    connected,
    folder: resolve(host.data, "devices", requestId),
    /** What the service does. Resolves with the exit code. */
    start: (version = runner.version, signal = off.signal) =>
      run(host, resolve(host.data, "devices", requestId), version, { say, signal }),
  };
}
type Computer = Awaited<ReturnType<typeof computer>>;

const allow = (
  who: Person,
  workspaceId: string,
  { requestId, code }: Pick<Computer, "requestId" | "code">,
) => who.call(endpoints.allowDevice, { workspaceId }, { requestId, code, userId: who.id });

const listOf = async (who: Person, workspaceId: string) =>
  (await who.ask(endpoints.devices, { workspaceId }, null)).devices;

const untilOnline = (who: Person, workspaceId: string, requestId: string, isOnline = true) =>
  vi.waitFor(
    async () => {
      const devices = await listOf(who, workspaceId);
      expect(devices.find(({ id }) => id === requestId)?.isOnline).toBe(isOnline);
    },
    { interval: 100 },
  );

async function team() {
  const [mira, ana, sam] = await Promise.all([person("Mira"), person("Ana"), person("Sam")]);
  const workspaceId = await found(mira);
  await join(mira, workspaceId, ana, "admin");
  await join(mira, workspaceId, sam);
  return { mira, ana, sam, workspaceId };
}

/** A computer that Sam has allowed, with its runner at work. */
async function device(sam: Person, workspaceId: string, origin?: string) {
  const it = await computer(origin);
  expect((await allow(sam, workspaceId, it)).status).toBe(200);
  await it.connected;
  const ended = it.start();
  ended.catch(() => undefined);
  await untilOnline(sam, workspaceId, it.requestId);
  return { ...it, ended };
}

const stored = (id: string) => unrestricted((tx) => tx.deviceRequest.findUnique({ where: { id } }));
const noDevice = (id: string) =>
  unrestricted(async (tx) => expect(await tx.device.count({ where: { id } })).toBe(0));

/** As if the database had last heard from it so long ago. */
const heardSecondsAgo = (id: string, seconds: number) =>
  unrestricted((tx) =>
    tx.device.updateMany({
      where: { id },
      data: { seenAt: new Date(Date.now() - seconds * 1000) },
    }),
  );

/** The connection of a device without its runner. */
function dial(headers: Record<string, string>, path: string = endpoints.deviceConnection.path) {
  const socket = new WebSocket(api.origin.replace("http", "ws") + path, { headers });
  // Ending one that never opened is an error too.
  socket.on("error", () => undefined);
  cleanups.push(() => {
    socket.terminate();
  });
  return socket;
}
async function refusal(socket: WebSocket) {
  const [, response] = z
    .tuple([
      z.unknown(),
      z.object({ statusCode: z.number(), headers: z.record(z.string(), z.unknown()) }),
    ])
    .parse(await once(socket, "unexpected-response"));
  return response;
}
const keyOf = async ({ folder }: Computer) =>
  z
    .object({ key: z.string() })
    .parse(JSON.parse(await readFile(resolve(folder, "device.json"), "utf8"))).key;
const credentials = (key: string, version = runner.version) => ({
  authorization: "Bearer " + key,
  [RUNNER_VERSION_HEADER]: version,
});

describe.concurrent("connecting a computer", () => {
  it("makes it a device that only its person sees", async () => {
    const { mira, ana, sam, workspaceId } = await team();
    const { requestId, connected, folder } = await device(sam, workspaceId);
    expect(await connected).toEqual({ folder, workspace: "Forma", person: "Sam" });
    expect(await listOf(sam, workspaceId)).toEqual([
      {
        id: requestId,
        name: "Sam’s MacBook",
        platform: "macos",
        isOnline: true,
        seenAt: expect.any(String),
      },
    ]);
    for (const other of [mira, ana]) {
      expect(await listOf(other, workspaceId)).toEqual([]);
      const refused = other.call(
        endpoints.disconnectDevice,
        { workspaceId, deviceId: requestId },
        null,
      );
      expect(await outcome(refused)).toEqual(problem(404, "not_found"));
    }
    expect(await listOf(sam, workspaceId)).toHaveLength(1);
  });

  it("keeps the key in a file of this person and only its hash on the server", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    const key = await keyOf(it);
    expect((await stat(it.folder)).mode & 0o777).toBe(0o700);
    expect((await stat(resolve(it.folder, "device.json"))).mode & 0o777).toBe(0o600);
    expect(it.said.join("\n")).not.toContain(key);
    expect((await stored(it.requestId))?.keyHash).toBe(hashToken(key));
    await allow(sam, workspaceId, it);
    const row = await unrestricted((tx) => tx.device.findFirst({ where: { id: it.requestId } }));
    expect(row?.keyHash).toBe(hashToken(key));
    expect(JSON.stringify(row)).not.toContain(key);
  });

  it("refuses a link that is ten minutes old, and leaves nothing on the computer", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    const { requestId } = it;
    const { expiresAt } = (await stored(requestId))!;
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    await unrestricted((tx) =>
      tx.deviceRequest.update({ where: { id: requestId }, data: { expiresAt: new Date() } }),
    );
    expect((await sam.call(endpoints.deviceRequest, { requestId }, null)).status).toBe(404);
    expect(await outcome(allow(sam, workspaceId, it))).toEqual(problem(404, "not_found"));
    await noDevice(requestId);
    await expect(it.connected).rejects.toThrow("Not connected");
    expect(existsSync(it.folder)).toBe(false);
  });

  it("refuses a link that was used, also after its device is gone", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    const { requestId } = it;
    await allow(sam, workspaceId, it);
    expect((await sam.call(endpoints.deviceRequest, { requestId }, null)).status).toBe(404);
    expect(await outcome(allow(sam, workspaceId, it))).toEqual(problem(404, "not_found"));
    expect(await listOf(sam, workspaceId)).toHaveLength(1);
    await sam.ask(endpoints.disconnectDevice, { workspaceId, deviceId: requestId }, null);
    expect(await outcome(allow(sam, workspaceId, it))).toEqual(problem(404, "not_found"));
    await noDevice(requestId);
  });

  it("ends when its person does not allow it", async () => {
    const { sam } = await team();
    const { requestId, connected } = await computer();
    await sam.ask(endpoints.refuseDevice, { requestId }, null);
    await expect(connected).rejects.toThrow("Not connected");
  });

  it("refuses the code of another computer, and the right one after five wrong ones", async () => {
    const { sam, workspaceId } = await team();
    const [mine, other] = [await computer(), await computer()];
    // A code of any other shape counts too.
    const wrong = [other.code, "", "K7PM", "0".repeat(1000), "ÄÖÜ"];
    for (const [tried, code] of wrong.entries()) {
      expect(await outcome(allow(sam, workspaceId, { ...mine, code }))).toEqual(
        problem(422, "wrong_code", { triesLeft: DEVICE_CODE_TRIES - tried - 1 }),
      );
    }
    expect(await outcome(allow(sam, workspaceId, mine))).toEqual(problem(404, "not_found"));
    const { requestId } = mine;
    expect((await sam.call(endpoints.deviceRequest, { requestId }, null)).status).toBe(404);
    await noDevice(requestId);
    await expect(mine.connected).rejects.toThrow("Not connected");
    // The other computer still waits.
    expect((await allow(sam, workspaceId, other)).status).toBe(200);
  });

  it("counts two wrong codes at once one after the other", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    const wrong = { ...it, code: "AAAA-AAAA" };
    for (let tried = 1; tried < DEVICE_CODE_TRIES; tried += 1) {
      await allow(sam, workspaceId, wrong);
    }
    const answers = await Promise.all([
      outcome(allow(sam, workspaceId, wrong)),
      outcome(allow(sam, workspaceId, wrong)),
    ]);
    expect(answers).toHaveLength(2);
    expect(answers).toEqual(
      expect.arrayContaining([
        problem(404, "not_found"),
        problem(422, "wrong_code", { triesLeft: 0 }),
      ]),
    );
    expect((await stored(it.requestId))?.wrongTries).toBe(DEVICE_CODE_TRIES);
    expect((await allow(sam, workspaceId, it)).status).toBe(404);
  });

  it("spends no try for someone who is not in the workspace, or not who the page showed", async () => {
    const { mira, sam, workspaceId } = await team();
    const outsider = await person("Kim");
    const it = await computer();
    const wrong = { ...it, code: "AAAA-AAAA" };
    const foreign = await outcome(allow(outsider, workspaceId, wrong));
    expect(foreign).toEqual(problem(404, "not_found"));
    expect(await outcome(allow(outsider, randomUUID(), wrong))).toEqual(foreign);
    expect(await outcome(allow(outsider, workspaceId, it))).toEqual(foreign);
    const { requestId, code } = it;
    const input = { requestId, code, userId: sam.id };
    expect(await outcome(mira.call(endpoints.allowDevice, { workspaceId }, input))).toEqual(
      problem(409, "wrong_account"),
    );
    // Also when the one signed in is not even a member.
    expect(await outcome(outsider.call(endpoints.allowDevice, { workspaceId }, input))).toEqual(
      problem(409, "wrong_account"),
    );
    expect((await stored(requestId))?.wrongTries).toBe(0);
    expect((await allow(sam, workspaceId, it)).status).toBe(200);
  });

  it("looks at the time after it has waited for another try", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    const { requestId: id } = it;
    let late: Promise<unknown> | undefined;
    await unrestricted(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "device_request" WHERE "id" = ${id}::uuid FOR UPDATE`;
      late = outcome(allow(sam, workspaceId, it));
      await untilBlocked(tx);
      await tx.deviceRequest.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() + 200) },
      });
      await tx.$executeRaw`SELECT pg_sleep(0.5)`;
    });
    expect(await late).toEqual(problem(404, "not_found"));
    await noDevice(id);
  });

  it("makes one device when Allow is pressed twice at once", async () => {
    const { mira, sam, workspaceId } = await team();
    const elsewhere = await found(mira);
    const it = await computer();
    const answers = await Promise.all([
      allow(sam, workspaceId, it),
      allow(sam, workspaceId, it),
      allow(mira, elsewhere, it),
    ]);
    expect(answers.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([200, 404, 404]);
    const rows = await unrestricted((tx) => tx.device.count({ where: { id: it.requestId } }));
    expect(rows).toBe(1);
  });
});

describe.concurrent("a connected computer", () => {
  it("removes itself after Disconnect while the other one stays, until Sam leaves", async () => {
    const { mira, sam, workspaceId } = await team();
    const [first, second] = [await device(sam, workspaceId), await device(sam, workspaceId)];
    const { requestId: deviceId } = first;
    const started = Date.now();
    await sam.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    expect(await first.ended).toBe(0);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(existsSync(first.folder)).toBe(false);
    expect(await listOf(sam, workspaceId)).toMatchObject([
      { id: second.requestId, isOnline: true },
    ]);
    expect(existsSync(second.folder)).toBe(true);

    await mira.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
    expect(await second.ended).toBe(0);
    expect(await readdir(resolve(second.host.data, "devices"))).toEqual([]);
  });

  it("removes itself when the workspace is deleted", async () => {
    const mira = await person("Mira");
    const workspaceId = await found(mira);
    const { ended, folder } = await device(mira, workspaceId);
    await mira.ask(endpoints.deleteWorkspace, { workspaceId }, null);
    expect(await ended).toBe(0);
    expect(existsSync(folder)).toBe(false);
  });

  it("removes itself at the next contact when it was off during Disconnect", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    await allow(sam, workspaceId, it);
    await it.connected;
    const { requestId: deviceId, folder, start } = it;
    await sam.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    expect(existsSync(folder)).toBe(true);
    expect(await start()).toBe(0);
    expect(existsSync(folder)).toBe(false);
  });

  it("is let go by one API when it is disconnected through another", async () => {
    const other = await listen();
    const { sam, workspaceId } = await team();
    const { requestId, ended } = await device(sam, workspaceId, other.origin);
    await sam.ask(endpoints.disconnectDevice, { workspaceId, deviceId: requestId }, null);
    expect(await ended).toBe(0);
  });

  it("gives way to a second runner with the same key, and stays online", async () => {
    const { sam, workspaceId } = await team();
    const first = await device(sam, workspaceId);
    const second = first.start();
    second.catch(() => undefined);
    expect(await first.ended).toBe(0);
    expect(first.said).not.toContain("Disconnected");
    expect(existsSync(first.folder)).toBe(true);
    await untilOnline(sam, workspaceId, first.requestId);
  });

  it("is offline when an API stops, and online again at the next one by itself", async () => {
    const other = await listen();
    const { sam, workspaceId } = await team();
    const { requestId } = await device(sam, workspaceId, other.origin);
    await other.stop();
    expect(await listOf(sam, workspaceId)).toMatchObject([{ id: requestId, isOnline: false }]);
    await listen({}, other.port);
    await untilOnline(sam, workspaceId, requestId);
  });

  it("stays online while it answers, and never comes back once its time ran out", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    await allow(sam, workspaceId, it);
    const { requestId: id } = it;
    const socket = dial(credentials(await keyOf(it)));
    let answers = true;
    socket.on("message", () => {
      if (answers) {
        socket.send(JSON.stringify({ type: "pong" }));
      }
    });
    await untilOnline(sam, workspaceId, id);
    await heardSecondsAgo(id, 15);
    await vi.waitFor(async () => {
      const [{ seenAt } = { seenAt: null }] = await listOf(sam, workspaceId);
      expect(Date.now() - Date.parse(seenAt ?? "")).toBeLessThan(10_000);
    });

    answers = false;
    const closed = once(socket, "close");
    await heardSecondsAgo(id, 31);
    // An answer that comes too late changes nothing.
    socket.send(JSON.stringify({ type: "pong" }));
    const [offline] = await listOf(sam, workspaceId);
    expect(offline?.isOnline).toBe(false);
    expect(await closed).toEqual([1012, expect.anything()]);
    expect(await listOf(sam, workspaceId)).toEqual([offline]);
  });

  it("is dropped after a message that nobody understands", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    await allow(sam, workspaceId, it);
    const socket = dial(credentials(await keyOf(it)));
    await once(socket, "message");
    const closed = once(socket, "close");
    socket.send(JSON.stringify({ type: "surprise" }));
    await closed;
    await untilOnline(sam, workspaceId, it.requestId, false);
    expect(socket.readyState).toBe(WebSocket.CLOSED);
  });

  it("gets the program of the API when it has another one, and only that one", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    await allow(sam, workspaceId, it);
    await it.connected;
    const program = resolve(it.folder, "runhall.mjs");
    const next = new TextEncoder().encode("the next program");
    const newer = await listen({
      runner: { ...runner, version: hashToken("the next program"), program: next },
    });
    const broken = await listen({ runner: { ...runner, version: "b".repeat(64) } });
    const moveTo = async (origin: string) => {
      const file = resolve(it.folder, "device.json");
      await writeFile(file, JSON.stringify({ origin, key: await keyOf(it) }));
    };
    await moveTo(broken.origin);
    await expect(it.start()).rejects.toThrow("not complete");
    expect(await readFile(program, "utf8")).toBe("the program");
    await moveTo(newer.origin);
    expect(await it.start()).toBe(75);
    expect(await readFile(program, "utf8")).toBe("the next program");
  });

  it("is offline half a minute after its API was killed, and online again once there is one", async () => {
    const probe = await listen();
    await probe.stop();
    const { port } = probe;
    const start = async () => {
      const child = spawn(
        process.execPath,
        ["--import", "tsx", "test/device-process.ts", String(port)],
        {
          cwd: resolve(import.meta.dirname, ".."),
          env: {
            ...process.env,
            DATABASE_URL: env.DATABASE_URL,
            BASE_URL: env.BASE_URL,
            NODE_ENV: "development",
          },
          stdio: ["ignore", "pipe", "inherit"],
        },
      );
      cleanups.push(() => {
        child.kill("SIGKILL");
      });
      await once(child.stdout, "data");
      return child;
    };
    const first = await start();
    const { sam, workspaceId } = await team();
    const { requestId } = await device(sam, workspaceId, "http://127.0.0.1:" + port);
    const killed = once(first, "exit");
    first.kill("SIGKILL");
    await killed;
    // Nobody could say so, and it is too early to tell.
    expect(await listOf(sam, workspaceId)).toMatchObject([{ isOnline: true }]);
    await heardSecondsAgo(requestId, 31);
    expect(await listOf(sam, workspaceId)).toMatchObject([{ isOnline: false }]);
    await start();
    await untilOnline(sam, workspaceId, requestId);
  });
});

const asking = () => ({
  name: "MacBook",
  platform: "macos" as const,
  keyHash: hashToken(randomUUID()),
});

describe("what works without a session", () => {
  it("refuses a key that no device has, and takes one from nowhere else", async () => {
    const { sam, workspaceId } = await team();
    const it = await computer();
    await allow(sam, workspaceId, it);
    const key = await keyOf(it);
    const unknown = await refusal(dial(credentials("x".repeat(43))));
    expect(unknown.statusCode).toBe(401);
    expect(unknown.headers[DEVICE_HEADER]).toBe("gone");
    const version = { [RUNNER_VERSION_HEADER]: runner.version };
    const { path } = endpoints.deviceConnection;
    for (const socket of [
      dial({ ...version, cookie: "key=" + key }),
      dial(version, path + "?key=" + key),
      dial({ ...version, cookie: sam.cookie() }),
    ]) {
      const { statusCode, headers } = await refusal(socket);
      expect(statusCode).toBe(401);
      // Without a key at all, nothing says that a device is gone.
      expect(headers[DEVICE_HEADER]).toBeUndefined();
    }
    const other = await refusal(dial(credentials(key, "an older one")));
    expect(other.statusCode).toBe(426);
    expect(other.headers[RUNNER_VERSION_HEADER]).toBe(runner.version);
    const asked = browser().send("GET", endpoints.deviceState.path, null, credentials("x"));
    expect(await outcome(asked)).toEqual(problem(404, "not_found"));
  });

  it("gives out the program, in the command that Your devices shows", async () => {
    const owner = await person("Mira");
    const workspaceId = await found(owner);
    const { command } = await owner.ask(endpoints.devices, { workspaceId }, null);
    const file = runnerFile(runner.version, "tgz");
    expect(command).toBe(
      `npx --yes --package=${env.BASE_URL}${file} runhall connect ${env.BASE_URL}`,
    );
    const answer = await browser().send("GET", file);
    expect([answer.status, await answer.text()]).toEqual([200, "the package"]);
  });

  it("lets one address ask ten times in ten minutes", async () => {
    const limited = startApp({ rateLimit: true });
    const visitor = browser(limited);
    for (let asked = 0; asked < 10; asked += 1) {
      await visitor.ask(endpoints.requestDevice, {}, asking());
    }
    expect(await outcome(visitor.call(endpoints.requestDevice, {}, asking()))).toEqual(
      problem(429, "too_many_requests"),
    );
    expect((await browser(limited).call(endpoints.requestDevice, {}, asking())).status).toBe(200);
  });

  it("keeps at most 500 open requests, and forgets the old ones", async () => {
    const rows = (expiresAt: Date) =>
      Array.from({ length: 500 }, () => ({ ...asking(), codeHash: "", expiresAt }));
    await unrestricted((tx) =>
      tx.deviceRequest.createMany({ data: rows(new Date(Date.now() + 60_000)) }),
    );
    expect(await outcome(browser().call(endpoints.requestDevice, {}, asking()))).toEqual(
      problem(429, "too_many_requests"),
    );
    await unrestricted((tx) => tx.deviceRequest.updateMany({ data: { expiresAt: new Date(0) } }));
    expect((await browser().call(endpoints.requestDevice, {}, asking())).status).toBe(200);
    await unrestricted((tx) => tx.$executeRaw`SELECT purge_device_requests()`);
    expect(await unrestricted((tx) => tx.deviceRequest.count())).toBe(1);
  });
});

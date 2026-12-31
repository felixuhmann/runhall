import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { DEVICE_MESSAGE_LIMIT, endpoints, RUNNER_VERSION_HEADER, toDevice } from "@company/shared";
import type {
  FromDevice,
  PickedModel,
  PlanLimits,
  ThreadModel,
  ToDevice,
  TurnPart,
} from "@company/shared";
import { serve } from "@hono/node-server";
import { afterAll, expect, vi } from "vite-plus/test";
import { WebSocket } from "ws";
import { z } from "zod";
import { pair as connectComputer } from "../../runner/src/connection/pairing.ts";
import type { Harness } from "../../runner/src/harnesses/harness.ts";
import type { Host } from "../../runner/src/system/host.ts";
import { run } from "../../runner/src/commands/run.ts";
import { createApp } from "../src/controllers/app.ts";
import type { AppOptions } from "../src/controllers/app.ts";
import { screenServer } from "../src/controllers/screen-server.ts";
import { checkAnswer } from "./extra-fields.ts";
import {
  env,
  found,
  helperOf,
  modelServer,
  options,
  person,
  read,
  unrestricted,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { runner } from "./runner.ts";

/** Tests run at once here, so what they started ends together. */
export const cleanups: Array<() => Promise<void> | void> = [];
afterAll(async () => {
  await Promise.all(cleanups.map((clean) => clean()));
});

/** An API with a port of its own. Any number of them share the database, as in a real installation. */
export async function listen(overrides: Partial<AppOptions> = {}, port = 0) {
  const { app, endStreams, close } = createApp({ ...options, ...overrides });
  const server = serve({
    hostname: "127.0.0.1",
    port,
    fetch: async (request, ...rest) =>
      checkAnswer(request.method, new URL(request.url).pathname, await app.fetch(request, ...rest)),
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

/** One in a process of its own, which a test can kill. */
export async function startApiProcess(port: number) {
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
        TEST_TOOL_PORT: new URL(modelServer.origin).port,
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  const exit = once(child, "exit");
  const kill = async () => {
    child.kill("SIGKILL");
    await exit;
  };
  cleanups.push(kill);
  await once(child.stdout, "data");
  return { kill };
}

/** A computer with a home folder of its own and a service manager that only writes down what it is told. */
export async function computer(origin: string) {
  const home = await mkdtemp(resolve(tmpdir(), "runhall-test-"));
  const told: Array<string> = [];
  const host: Host = {
    platform: "macos",
    home,
    data: resolve(home, "data"),
    uid: 501,
    node: process.execPath,
    path: "/usr/bin",
    programs: [],
    env: {},
    hasDesktop: false,
    chatGpt: { auth: "", api: "" },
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
    start: (version = runner.version, signal = off.signal, harnesses: Array<Harness> = []) =>
      run(host, resolve(host.data, "devices", requestId), version, { say, signal, harnesses }),
  };
}
export type Computer = Awaited<ReturnType<typeof computer>>;

export const allow = (
  who: Person,
  workspaceId: string,
  { requestId, code }: Pick<Computer, "requestId" | "code">,
) => who.call(endpoints.allowDevice, { workspaceId }, { requestId, code, userId: who.id });

export const listOf = async (who: Person, workspaceId: string) =>
  (await who.ask(endpoints.devices, { workspaceId }, null)).devices;

export const untilOnline = (who: Person, workspaceId: string, requestId: string, isOnline = true) =>
  vi.waitFor(
    async () => {
      const devices = await listOf(who, workspaceId);
      expect(devices.find(({ id }) => id === requestId)?.isOnline).toBe(isOnline);
    },
    { timeout: 20_000, interval: 100 },
  );

export const keyOf = async ({ folder }: Computer) =>
  z
    .object({ key: z.string() })
    .parse(JSON.parse(await readFile(resolve(folder, "device.json"), "utf8"))).key;

/** As if the database had last heard from it so long ago. */
export const heardSecondsAgo = (id: string, seconds: number) =>
  unrestricted((tx) =>
    tx.device.updateMany({
      where: { id },
      data: { seenAt: new Date(Date.now() - seconds * 1000) },
    }),
  );

const isOf =
  <Type extends ToDevice["type"]>(type: Type) =>
  (message: ToDevice): message is Extract<ToDevice, { type: Type }> =>
    message.type === type;

/**
 * A computer that this person has allowed, without a runner. The test says each message itself, also
 * those that no runner would send.
 */
export async function bareDevice(
  who: Person,
  workspaceId: string,
  { origin, model }: { origin: string; model: string },
) {
  const it = await allowed(who, workspaceId, origin);
  const key = await keyOf(it);

  /** Without `names` it does not say what it has. */
  async function dial(
    turns: Array<{ turnId: string; heard: number }> = [],
    names: Array<string> | null = [model],
  ) {
    const socket = new WebSocket(origin.replace("http", "ws") + endpoints.deviceConnection.path, {
      headers: { authorization: "Bearer " + key, [RUNNER_VERSION_HEADER]: runner.version },
      maxPayload: DEVICE_MESSAGE_LIMIT,
    });
    cleanups.push(() => {
      socket.terminate();
    });
    const heard: Array<ToDevice> = [];
    /** Whether a call of its own still runs, so that no turn can close. */
    const busy = { isBusy: false };
    /** The number of the last part of each turn. */
    const said = new Map<string, number>();
    const send = (message: FromDevice) => {
      if (message.type === "part") {
        said.set(message.turnId, message.number);
      }
      socket.send(JSON.stringify(message));
    };
    socket.on("message", (data: Buffer) => {
      const message = toDevice.parse(JSON.parse(data.toString()));
      if (message.type === "ping") {
        send({ type: "pong" });
      }
      if (message.type === "result" && "isClosing" in message.result && !busy.isBusy) {
        const { turnId } = message;
        const part = { kind: "failed", reason: "retry" } as const;
        send({ type: "part", turnId, number: (said.get(turnId) ?? 0) + 1, part });
        return;
      }
      heard.push(message);
    });
    /** The next message of this kind, once. */
    const next = <Type extends ToDevice["type"]>(type: Type) =>
      vi.waitFor(
        () => {
          const message = heard.find(isOf(type));
          if (!message) {
            throw new Error("The device has heard no " + type);
          }
          heard.splice(heard.indexOf(message), 1);
          return message;
        },
        { timeout: 20_000 },
      );
    await next("ping");
    send({ type: "resume", turns });
    /** Says which models the computer has from now on. */
    const offer = (offered: Array<string>, limits: PlanLimits | null = null) => {
      const models = offered.map((name) => ({ name, title: name, contextWindow: null }));
      const harnesses = offered.length
        ? [
            {
              state: "ready" as const,
              harness: "scripted" as const,
              pays: "plan" as const,
              plan: null,
              limits,
              models,
            },
          ]
        : [];
      send({ type: "report", harnesses });
    };
    if (names) {
      offer(names);
    }
    return {
      socket,
      /** Resolves once Runhall knows that it is gone. */
      hangUp: async () => {
        socket.terminate();
        await untilOnline(who, workspaceId, it.requestId, false);
      },
      heard,
      busy,
      send,
      offer,
      next,
      /** Takes the next turn and starts it. */
      begin: async () => {
        const { turnId, begin } = await next("begin");
        const say = (number: number, part: TurnPart) => {
          send({ type: "part", turnId, number, part });
        };
        say(1, { kind: "begun" });
        await next("ack");
        return { turnId, begin, say };
      },
    };
  }
  return { ...it, dial };
}

/** Waits until this person can pick a model of their computer. */
export const untilOffered = (who: Person, workspaceId: string) =>
  vi.waitFor(async () => {
    const { devices } = await who.ask(endpoints.modelChoices, { workspaceId }, null);
    expect(devices).toHaveLength(1);
  });

/** Mira and a computer of theirs whose every message the test says. */
export async function bareDesk(origin: string) {
  const mira = await person("Mira");
  const workspaceId = await found(mira);
  const agentId = await helperOf(mira, workspaceId);
  const device = await bareDevice(mira, workspaceId, { origin, model: "bare" });
  const line = await device.dial();
  const { requestId: deviceId } = device;
  const picked = { deviceId, harness: "scripted", model: "bare" } satisfies ThreadModel;
  await untilOffered(mira, workspaceId);
  const ask = async (question: string) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await mira.ask(endpoints.ask, target, {
      agentId,
      shared: false,
      question,
      files: [],
      skills: [],
      model: picked,
    });
    return target;
  };
  return { mira, workspaceId, agentId, device, deviceId, picked, line, ask };
}

/** Waits until the thread waits for its device. */
export const untilWaits = (who: Person, target: Target) =>
  vi.waitFor(
    async () => {
      const seen = await read(who, target);
      expect([seen.run.status, seen.run.waitsForDevice]).toEqual(["queued", true]);
      return seen;
    },
    { timeout: 30_000, interval: 50 },
  );

/** Goes on without the device, from the run that this person sees now. */
export async function goOnCompany(
  who: Person,
  target: Target,
  model: PickedModel,
  id: string = randomUUID(),
) {
  const { run } = await read(who, target);
  return who.ask(endpoints.continueOnCompany, target, {
    id,
    runId: run.id,
    claim: run.claim,
    model,
  });
}

/** One answer of the model on a device. */
export const stepOf = (
  text: string,
  ...calls: Array<{ callId: string; tool: string; input: object }>
): Extract<TurnPart, { kind: "step" }> => ({
  kind: "step",
  text,
  calls: calls.map((call) => ({ ...call, input: JSON.stringify(call.input) })),
  tokens: { input: 20, output: 5 },
  isLast: calls.length === 0,
  session: null,
});

async function allowed(who: Person, workspaceId: string, origin: string) {
  const it = await computer(origin);
  expect((await allow(who, workspaceId, it)).status).toBe(200);
  await it.connected;
  return it;
}

/** A computer that this person has allowed, with its runner at work. */
export async function startDevice(
  who: Person,
  workspaceId: string,
  { origin, harnesses = [] }: { origin: string; harnesses?: Array<Harness> },
) {
  const it = await allowed(who, workspaceId, origin);
  const off = new AbortController();
  cleanups.push(() => {
    off.abort();
  });
  const ended = it.start(runner.version, off.signal, harnesses);
  ended.catch(() => undefined);
  await untilOnline(who, workspaceId, it.requestId);
  return { ...it, ended, off };
}

/**
 * The same with its runner in a process of its own. `model` is the address and the home folder that
 * `runner-process.ts` takes.
 */
export async function startDeviceProcess(
  who: Person,
  workspaceId: string,
  { origin, model }: { origin: string; model: Array<string> },
) {
  const it = await allowed(who, workspaceId, origin);
  const start = async () => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "test/runner-process.ts", it.folder, ...model],
      { cwd: resolve(import.meta.dirname, ".."), stdio: ["ignore", "ignore", "inherit"] },
    );
    const exit = once(child, "exit");
    await untilOnline(who, workspaceId, it.requestId);
    return {
      kill: async () => {
        child.kill("SIGKILL");
        await exit;
      },
      signal: (signal: "SIGSTOP" | "SIGCONT") => child.kill(signal),
    };
  };
  let runner = await start();
  cleanups.push(() => runner.kill());
  /** Kills the runner, which loses its turns. */
  const away = async () => {
    await runner.kill();
    await untilOnline(who, workspaceId, it.requestId, false);
  };
  const back = async () => {
    runner = await start();
  };
  return {
    ...it,
    away,
    back,
    restart: async () => {
      await away();
      await back();
    },
    /** Like a lid that closes, until `wake`. */
    freeze: () => runner.signal("SIGSTOP"),
    wake: () => runner.signal("SIGCONT"),
  };
}

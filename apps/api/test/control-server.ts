import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { normalize } from "node:path/posix";
import { buffer } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { ANSWER_HEADER, takeover, newCommand, outputQuery, pageAction } from "@company/computer";
import type { Driver, CommandState, ComputerStatus, RecordedAction } from "@company/computer";
import { endpoints } from "@company/shared";
import { afterAll } from "vite-plus/test";
import { WebSocketServer } from "ws";
import { z } from "zod";
import { found, pickModel, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

/** No worker reaches Docker here, so a computer is only where its row says. */
export const NO_DOCKER = "/nonexistent/docker.sock";

const open: Array<() => void> = [];
afterAll(() => {
  for (const close of open) {
    close();
  }
});

/**
 * Stands in for the control server of a computer, as the contract describes it. A command "echo hi"
 * ends at once with what it says. Every other one goes on until `end`.
 */
export async function controlServer() {
  const asked: Array<string> = [];
  /** Every command that started, with each start. */
  const started: Array<string> = [];
  const commands = new Map<string, { command: string; output: string; state: CommandState }>();
  const stopped = new Set<string>();
  const files = new Map<string, Buffer>();
  /** The zips of folders. */
  const folders = new Map<string, Buffer>();
  const refusals: Array<number> = [];
  const pages: Array<unknown> = [];
  let picture: Buffer | null = null;
  let driver: Driver | null = null;
  let recording: NonNullable<ComputerStatus["recording"]> | null = null;
  let shown: { actions: Array<RecordedAction>; page: string | null } = { actions: [], page: null };
  let idle = 300_000;
  let deadline = 0;
  let losePage = false;
  let pageHangs = false;
  let hold: { part: string; at: "before" | "after"; reached: () => void } | null = null;

  const endRecording = () => {
    if (driver === null && recording) {
      recording.state = "ended";
    }
  };

  /** Never answers the held request. Its sender has to go. */
  const isHeld = (request: string, at: "before" | "after") => {
    if (hold?.at !== at || !request.includes(hold.part)) {
      return false;
    }
    hold.reached();
    hold = null;
    return true;
  };

  async function answer(method: string, url: URL, body: Buffer): Promise<[number, unknown]> {
    const [, kind = "", run = "", , id] = url.pathname.split("/");
    const key = `${run} ${id}`;
    const stop = { state: "stopped", because: "asked", milliseconds: 1 } as const;
    if (kind === "driver") {
      const next = method === "PUT" ? takeover.parse(JSON.parse(body.toString())) : null;
      if (driver && driver.person !== (next?.person ?? url.searchParams.get("person"))) {
        return [409, null];
      }
      const previous = driver;
      if (!next) {
        driver = null;
        endRecording();
        return [200, previous];
      }
      if (!driver) {
        deadline = Date.now() + idle;
        driver = { ...next, id: randomUUID(), remainingMs: idle };
      }
      return [200, driver];
    }
    if (kind === "status") {
      if (driver) {
        driver = deadline > Date.now() ? { ...driver, remainingMs: deadline - Date.now() } : null;
        endRecording();
      }
      return [
        200,
        {
          idleSeconds: 0,
          homeBytes: null,
          viewers: 0,
          downloads: 0,
          driver,
          recording,
          running: 0,
        },
      ];
    }
    if (kind === "recordings") {
      const [person, thread] = [url.searchParams.get("person"), url.searchParams.get("thread")];
      const isOwn =
        recording?.id === run && recording.person === person && recording.thread === thread;
      if (method === "PUT") {
        const isTheirs = recording?.person === person && recording.thread === thread;
        if (
          driver?.person !== person ||
          (recording && !isOwn && (recording.state === "recording" || !isTheirs))
        ) {
          return [409, null];
        }
        recording = {
          id: run,
          person: person ?? "",
          thread: thread ?? "",
          state: "recording",
          milliseconds: 1000,
          actions: shown.actions.length,
        };
        return [200, { state: "recording", actions: [], page: null }];
      }
      if (method === "DELETE") {
        recording = isOwn ? null : recording;
        return [204, null];
      }
      if (!isOwn || !recording) {
        return [404, null];
      }
      recording.state = "ended";
      return pageHangs ? [409, null] : [200, { state: "ended", ...shown }];
    }
    if (url.pathname.endsWith("/picture") || url.pathname.endsWith("/screen")) {
      return [200, picture ?? Buffer.from("picture-" + url.pathname.split("/").at(-1))];
    }
    if (kind === "threads" && url.pathname.endsWith("/page")) {
      const action = pageAction.parse(JSON.parse(body.toString()));
      pages.push(action);
      return [
        200,
        {
          url: "https://shop.example/order",
          title: "Order",
          text: '- button "Send order" [active] [ref=abc_e1]',
          next: null,
          notes: [],
        },
      ];
    }
    if (kind === "files") {
      const path = normalize(url.searchParams.get("path") ?? "");
      if (method === "PUT") {
        files.set(path, body);
        return [204, null];
      }
      const bytes = files.get(path);
      return bytes ? [200, bytes] : [404, { reason: "not_found", message: `No file ${path}.` }];
    }
    if (kind === "folders") {
      const path = normalize(url.searchParams.get("path") ?? "");
      folders.set(path, folders.get(path) ?? body);
      return [204, null];
    }
    if (url.pathname.endsWith("/mouse")) {
      return [204, null];
    }
    if (method === "DELETE") {
      if (!id) {
        stopped.add(run);
      }
      for (const [name, it] of commands) {
        if ((id ? name === key : name.startsWith(run + " ")) && it.state.state === "running") {
          it.state = stop;
        }
      }
      return [204, null];
    }
    if (method === "PUT" && !commands.has(key)) {
      const { command } = newCommand.parse(JSON.parse(body.toString()));
      const said = /^echo (.*)$/su.exec(command)?.[1];
      if (!stopped.has(run)) {
        started.push(command);
      }
      commands.set(key, {
        command,
        output: said === undefined ? "" : said + "\n",
        state: stopped.has(run)
          ? stop
          : said === undefined
            ? { state: "running" }
            : { state: "ended", exitCode: 0, milliseconds: 1 },
      });
    }
    const it = commands.get(key);
    if (!it) {
      return [404, { reason: "not_found", message: "No such command." }];
    }
    const { after, wait } = outputQuery.parse(Object.fromEntries(url.searchParams));
    const start = after < 0 ? Math.max(0, it.output.length + after) : after;
    const until = Date.now() + wait * 1000;
    while (it.state.state === "running" && it.output.length <= start && Date.now() < until) {
      await sleep(20);
    }
    const size = it.output.length;
    return [
      200,
      { state: it.state, log: "~/log", output: it.output.slice(start), next: size, size },
    ];
  }

  const server = createServer((request, response) => {
    void (async () => {
      const { method = "", url = "" } = request;
      const line = `${method} ${url}`;
      asked.push(line);
      const body = await buffer(request);
      if (isHeld(line, "before")) {
        return;
      }
      const refusal = refusals.pop();
      const [status, content] = refusal
        ? [refusal, null]
        : await answer(method, new URL(url, "http://computer"), body);
      if (isHeld(line, "after")) {
        return;
      }
      if (losePage && url.endsWith("/page")) {
        losePage = false;
        response.destroy();
        return;
      }
      response.writeHead(status, { [ANSWER_HEADER]: "1" });
      response.end(
        Buffer.isBuffer(content) ? content : status === 204 ? null : JSON.stringify(content),
      );
    })();
  });
  const viewers = new WebSocketServer({ server });
  viewers.on("connection", (client, request) => {
    if (request.headers.origin || !request.headers.authorization) {
      return client.terminate();
    }
    client.send(Buffer.from(request.url ?? ""));
    client.on("message", (bytes) => client.send(bytes));
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  const close = () => {
    for (const client of viewers.clients) {
      client.terminate();
    }
    viewers.close();
    server.close();
    server.closeAllConnections();
  };
  open.push(close);
  const { port } = z.object({ port: z.number() }).parse(server.address());
  const only = (command: string) => {
    const it = [...commands.values()].find((other) => other.command === command);
    if (!it) {
      throw new Error("The computer does not know this command: " + command);
    }
    return it;
  };
  return {
    port,
    driver: () => driver,
    idleAfter: (ms: number) => {
      idle = ms;
    },
    asked,
    /** What a person does while they record. */
    show: (actions: Array<RecordedAction>, page: string | null = null) => {
      shown = { actions, page };
    },
    /** The person has done nothing for as long as a takeover lasts. */
    forgetDriver: () => {
      deadline = 0;
    },
    /** A page that does not say what was typed into it, so that nobody gets the recording. */
    hangPage: (hangs: boolean) => {
      pageHangs = hangs;
    },
    /** What the computer still has of a recording. */
    recording: () => recording,
    pages,
    /** What every picture shows from now on. */
    look: (content: Buffer) => {
      picture = content;
    },
    loseNextPage: () => {
      losePage = true;
    },
    started,
    files,
    folders,
    close,
    write: (command: string, output: string) => {
      only(command).output += output;
    },
    end: (command: string, exitCode = 0) => {
      only(command).state = { state: "ended", exitCode, milliseconds: 1 };
    },
    stateOf: (command: string) => only(command).state.state,
    /** Fails this many requests from now on. */
    fail: (times: number) => {
      refusals.push(...Array.from({ length: times }, () => 500));
    },
    /** Resolves once a request with these words is there. It is never answered. */
    hold: (part: string, at: "before" | "after") =>
      new Promise<void>((reached) => {
        hold = { part, at, reached };
      }),
  };
}
export type ControlServer = Awaited<ReturnType<typeof controlServer>>;

/** A private agent that follows scripts, and its computer, which is awake. */
export async function agentWithComputer(
  owner: Person,
  computer: { port: number },
  name = "follows",
) {
  const workspaceId = await found(owner);
  const model = await pickModel(owner, workspaceId, name);
  const agentId = randomUUID();
  await owner.ask(
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Payroll",
      face: "🧮",
      instructions: "Prepare payroll.",
      model,
      skillIds: [],
      access: { kind: "private" },
    },
  );
  const home = new Date();
  await giveComputer({ workspaceId, agentId, userId: owner.id }, computer.port, home);
  return { workspaceId, agentId, model, home: home.toISOString() };
}

export const giveComputer = (
  place: { workspaceId: string; agentId: string; userId: string | null },
  port: number,
  homeCreatedAt = new Date(),
) =>
  unrestricted((tx) =>
    tx.computer.create({
      data: { ...place, agentKind: place.userId ? "private" : "public", homeCreatedAt, port },
    }),
  );

type Calls = Array<{ name: string; input: object }>;
/** The words for the model "follows": what it calls in each step. */
export const steps = (...calls: Array<Calls>) => "Calls: " + JSON.stringify(calls);
export const run = (command: string, wait?: number) => ({
  name: "run_command",
  input: { command, ...(wait !== undefined && { wait }) },
});

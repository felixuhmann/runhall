import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { ANSWER_HEADER, COMMAND_MEMORY_MS } from "@company/computer";
import { endpoints } from "@company/shared";
import type { Computer } from "@company/shared";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { z } from "zod";
import { dockerClient } from "../src/platform/docker.ts";
import { DockerAway, wake as wakeUp } from "../src/modules/computers/host.service.ts";
import type { Docker } from "../src/modules/computers/host.service.ts";
import { runCommand } from "../src/modules/computers/commands.service.ts";
import type { Sent } from "../src/modules/tools/tool.ts";
import { createRuntime } from "../src/app/runtime.ts";
import {
  askNew,
  browser,
  found,
  join,
  options,
  outcome,
  PASSWORD,
  person,
  pickModel,
  problem,
  startApp,
  stored,
  unrestricted,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";

// Everything here runs without Docker. With it, see computers.computer.test.ts.

let mira: Person;
let ana: Person;

beforeAll(async () => {
  [mira, ana] = await Promise.all([person("Mira"), person("Ana")]);
});

const make = async (
  workspaceId: string,
  access: { kind: "private" } | { kind: "public"; reads: Array<string>; edits: Array<string> },
) => {
  const target = { workspaceId, agentId: randomUUID() };
  const about = {
    name: "Payroll",
    face: "🧮",
    instructions: "Prepare payroll.",
    model: null,
    skillIds: [],
  };
  await mira.ask(endpoints.createAgent, target, { ...about, access });
  return target;
};

async function team() {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, ana);
  return workspaceId;
}

/** A process of its own, as far as the database can tell. */
function runtime() {
  const made = createRuntime(options);
  onTestFinished(async () => {
    await Promise.all([made.database.close(), made.modelFetch.close()]);
  });
  return made;
}

/**
 * Stands in for the control server of a computer. Returns its port and what it was asked. The
 * connection breaks off instead of a status of 0.
 */
async function fakeComputer(
  statusOf: (request: string) => number = () => 200,
  header = ANSWER_HEADER,
) {
  const asked: Array<string> = [];
  const server = createServer(({ method, url }, response) => {
    const request = `${method} ${url}`;
    asked.push(request);
    const status = statusOf(request);
    if (status === 0) {
      response.destroy();
      return;
    }
    response.writeHead(status, { [header]: "1" });
    const state = { state: "ended", exitCode: 0, milliseconds: 1 };
    response.end(JSON.stringify({ state, log: "log", output: "hi\n", next: 3, size: 3 }));
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  onTestFinished(() => void server.close());
  const { port } = z.object({ port: z.number() }).parse(server.address());
  return { asked, port, close: () => once(server.close(), "close") };
}

const no = () => false;
const everyone = { kind: "public" as const, reads: [], edits: [] };
const own = { kind: "private" as const };
type Target = Awaited<ReturnType<typeof make>>;

const wake = (who: Person, target: Target) => who.ask(endpoints.wakeComputer, target, null);
const look = (who: Person, target: Target) => who.ask(endpoints.computer, target, null);
const share = (target: Target, userId: string) =>
  mira.ask(endpoints.shareAgent, target, { userIds: [userId] });
const wakeJobs = async ({ agentId }: Target) => {
  const rows = await unrestricted(
    (tx) => tx.$queryRaw<Array<{ data: unknown }>>`
      SELECT data FROM pgboss.job WHERE name = 'wake' AND data->>'agentId' = ${agentId}`,
  );
  return rows.map(({ data }) => data);
};
const lose = (target: Target) =>
  unrestricted((tx) =>
    tx.computer.updateMany({
      where: target,
      data: { problem: "lost", homeCreatedAt: new Date(), askedAt: null },
    }),
  );

describe.concurrent("a computer", () => {
  it("is not there on a server without Docker, which says so and changes nothing", async () => {
    const workspaceId = await team();
    const target = await make(workspaceId, own);
    const visitor = browser(startApp({ computers: null }));
    await visitor.send("POST", "/api/auth/sign-in/email", {
      email: mira.email,
      password: PASSWORD,
    });
    const none = { state: "unavailable" } satisfies Computer;
    for (const endpoint of [endpoints.computer, endpoints.wakeComputer, endpoints.resetComputer]) {
      await expect(visitor.ask(endpoint, target, null)).resolves.toEqual(none);
    }
    expect((await stored(workspaceId)).computers).toEqual([]);
  });

  it("is asked to wake up once, however often people ask", async () => {
    const target = await make(await team(), everyone);
    await expect(look(mira, target)).resolves.toEqual({
      state: "asleep",
      problem: null,
    });
    const answers = await Promise.all([mira, ana, mira, ana].map((who) => wake(who, target)));
    expect(new Set(answers.map(({ state }) => state))).toEqual(new Set(["waking"]));
    const jobs = await wakeJobs(target);
    expect(jobs).toHaveLength(1);
    const { computers } = await stored(target.workspaceId);
    expect(jobs).toMatchObject(computers.map(({ id }) => ({ ...target, userId: null, id })));
  });

  it("is one for everyone with a public agent, and one for each person with a private one", async () => {
    const workspaceId = await team();
    const [ours, mine] = [await make(workspaceId, everyone), await make(workspaceId, own)];
    await share(mine, ana.id);
    await wake(mira, ours);
    await expect(look(ana, ours)).resolves.toMatchObject({ state: "waking" });
    await wake(mira, mine);
    await expect(look(ana, mine)).resolves.toMatchObject({ state: "asleep" });
    await wake(ana, mine);
    const { computers } = await stored(workspaceId);
    expect(computers).toHaveLength(3);
    expect(new Set(computers.map(({ userId }) => userId))).toEqual(
      new Set([null, mira.id, ana.id]),
    );
  });

  it("is only for people who can use the agent", async () => {
    const target = await make(await team(), own);
    for (const endpoint of [endpoints.computer, endpoints.wakeComputer, endpoints.resetComputer]) {
      await expect(outcome(ana.call(endpoint, target, null))).resolves.toEqual(
        problem(404, "not_found"),
      );
    }
  });

  it("goes with the share, the member, the agent and the workspace it belongs to", async () => {
    const workspaceId = await team();
    const target = await make(workspaceId, own);
    const left = async () => (await stored(workspaceId)).computers.map(({ userId }) => userId);
    await share(target, ana.id);
    await wake(mira, target);
    await wake(ana, target);
    await mira.ask(endpoints.stopSharingAgent, { ...target, userId: ana.id }, null);
    await expect(left()).resolves.toEqual([mira.id]);

    await share(target, ana.id);
    // Nothing of the old one comes back.
    await expect(look(ana, target)).resolves.toMatchObject({ state: "asleep" });
    await wake(ana, target);
    await mira.ask(endpoints.removeMember, { workspaceId, userId: ana.id }, null);
    await expect(left()).resolves.toEqual([mira.id]);

    await mira.ask(endpoints.deleteAgent, target, null);
    await expect(left()).resolves.toEqual([]);
  });

  it("stays off when its files are gone, until a person starts with an empty one", async () => {
    const workspaceId = await team();
    const target = await make(workspaceId, own);
    await wake(mira, target);
    const homeCreatedAt = new Date();
    await unrestricted((tx) => tx.computer.updateMany({ where: target, data: { homeCreatedAt } }));
    // Only a lost computer is emptied, whoever asks for it and whenever that arrives.
    await mira.ask(endpoints.resetComputer, target, null);
    await expect(wakeJobs(target)).resolves.toHaveLength(1);
    expect((await stored(workspaceId)).computers).toMatchObject([{ homeCreatedAt }]);

    await lose(target);
    await expect(wake(mira, target)).resolves.toEqual({ state: "lost" });
    await expect(wakeJobs(target)).resolves.toHaveLength(1);
    for (const _ of [1, 2]) {
      await expect(mira.ask(endpoints.resetComputer, target, null)).resolves.toEqual({
        state: "waking",
        problem: null,
      });
    }
    await expect(wakeJobs(target)).resolves.toHaveLength(2);
    const { computers } = await stored(workspaceId);
    expect(computers).toMatchObject([{ problem: null, homeCreatedAt: null }]);
  });
});

describe("a worker whose Docker does not answer", () => {
  it("wakes the computer that was asked for, and not one that the agent got since", async () => {
    const workspaceId = await team();
    const target = await make(workspaceId, own);
    const { agentId } = target;
    await share(target, ana.id);
    await wake(ana, target);
    await mira.ask(endpoints.stopSharingAgent, { ...target, userId: ana.id }, null);
    await share(target, ana.id);
    const ended = () =>
      vi.waitFor(async () => {
        const open = await unrestricted(
          (tx) => tx.$queryRaw<Array<unknown>>`
            SELECT 1 FROM pgboss.job
            WHERE name = 'wake' AND data->>'agentId' = ${agentId} AND state <> 'completed'`,
        );
        expect(open).toEqual([]);
      }, 20_000);
    await work({}, dockerClient("/nonexistent/docker.sock"));
    await ended();
    expect((await stored(workspaceId)).computers).toEqual([]);
  });

  it("says so, and people can ask again", async () => {
    const target = await make(await team(), own);
    for (const jobs of [1, 2]) {
      await wake(mira, target);
      await vi.waitFor(
        () =>
          expect(look(mira, target)).resolves.toEqual({
            state: "asleep",
            problem: "docker_away",
          }),
        { timeout: 20_000 },
      );
      await expect(wakeJobs(target)).resolves.toHaveLength(jobs);
    }
  });

  it("leaves the database to others while many wait to start", async () => {
    const { database } = runtime();
    const { promise: first, resolve: finish } = Promise.withResolvers<void>();
    const done: Array<number> = [];
    const turns = Array.from({ length: 20 }, (_, index) =>
      database.inTurn(async () => {
        await first;
        done.push(index);
      }, no),
    );
    await expect(database.membershipsOf(mira.id)).resolves.toBeInstanceOf(Array);
    finish();
    await Promise.all(turns);
    expect(done).toEqual(turns.map((_, index) => index));
  });

  it("knows when it has lost its turn, because another worker has the next one", async () => {
    const [one, two] = [runtime(), runtime()];
    const started = Promise.withResolvers<void>();
    const first = one.database.inTurn(async (held) => {
      started.resolve();
      await vi.waitFor(() => {
        expect(held.aborted).toBe(true);
      }, 10_000);
    }, no);
    await started.promise;
    await unrestricted(
      (tx) => tx.$queryRaw`
        SELECT pg_terminate_backend(pid) FROM pg_locks
        WHERE locktype = 'advisory' AND granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    );
    await expect(two.database.inTurn(() => Promise.resolve("next"), no)).resolves.toBe("next");
    await first;
  });

  it("does nothing for a computer whose agent is gone by then", async () => {
    const workspaceId = await team();
    const target = await make(workspaceId, own);
    await wake(mira, target);
    await mira.ask(endpoints.deleteAgent, target, null);
    await vi.waitFor(
      async () => {
        const rows = await unrestricted(
          (tx) => tx.$queryRaw<Array<{ state: string }>>`
            SELECT state::text FROM pgboss.job WHERE name = 'wake' AND data->>'agentId' = ${target.agentId}`,
        );
        expect(rows).toEqual([{ state: "completed" }]);
      },
      { timeout: 20_000 },
    );
    expect((await stored(workspaceId)).computers).toEqual([]);
  });
});

/** A run of an agent whose computer was awake at this port, and the command "a" of that run. */
async function callAt(port: number) {
  const workspaceId = await team();
  const model = await pickModel(mira, workspaceId, "works");
  const target = { workspaceId, agentId: randomUUID() };
  const about = {
    name: "Payroll",
    face: "🧮",
    instructions: "Prepare payroll.",
    skillIds: [],
    model,
  };
  await mira.ask(endpoints.createAgent, target, { ...about, access: own });
  const { conversationId } = await askNew(mira, workspaceId, "Go", target.agentId);
  const home = new Date();
  const claim = 100;
  const { runId, computerId } = await unrestricted(async (tx) => {
    const run = await tx.run.findFirstOrThrow({ where: { conversationId } });
    await tx.run.updateMany({ where: { id: run.id }, data: { status: "running", claim } });
    const it = await tx.computer.create({
      data: { ...target, agentKind: "private", userId: mira.id, homeCreatedAt: home, port },
    });
    return { runId: run.id, computerId: it.id };
  });
  const host = {
    ...runtime(),
    computers: options.computers,
    docker: dockerClient("/nonexistent/docker.sock"),
  };
  const never = new AbortController().signal;
  let sent: Sent | null = null;
  return {
    path: `/runs/${runId}/commands/a`,
    run: () =>
      runCommand(
        host,
        { ...target, conversationId, reader: { userId: mira.id } },
        { id: "a", command: "echo hi", seconds: 5 },
        {
          job: { workspaceId, conversationId, runId },
          sent,
          signal: never,
          markSent: () => Promise.resolve(true),
        },
        () => Promise.resolve(true),
      ),
    /** As a worker that was lost right after this. */
    record: (more: { computerId?: string; home?: Date; at?: Date } = {}) => {
      const { at, ...detail } = { computerId, home, at: new Date(), ...more };
      sent = { runId, at, detail: { ...detail, home: detail.home.toISOString() } };
    },
  };
}

const known = { kind: "known", output: "hi\n" };

describe("a command", () => {
  it("goes straight to where the computer was the last time", async () => {
    const { asked, port } = await fakeComputer();
    const { run, path } = await callAt(port);
    await expect(run()).resolves.toMatchObject(known);
    expect(asked).toEqual([
      "PUT " + path,
      `GET ${path}?after=-2000`,
      `GET ${path}?after=0`,
      `GET ${path}?after=-20000`,
    ]);
  });

  it("is never taken by another program that has the port of a computer now", async () => {
    const { asked, port } = await fakeComputer(() => 200, "server");
    const { run, path } = await callAt(port);
    await expect(run()).resolves.toEqual({ kind: "off", problem: "docker_away" });
    expect(asked).toEqual(["PUT " + path, "GET /status"]);
  });

  it("that was written down and never sent goes to the same computer, while that remembers it", async () => {
    const { asked, port } = await fakeComputer();
    const { run, path, record } = await callAt(port);
    record({ at: new Date(Date.now() - COMMAND_MEMORY_MS + 60_000) });
    await expect(run()).resolves.toMatchObject(known);
    expect(asked[0]).toBe("PUT " + path);
  });

  it.each([
    ["that the computer has forgotten by now", { at: new Date(Date.now() - COMMAND_MEMORY_MS) }],
    ["that went to another home folder", { home: new Date(0) }],
    ["that went to another computer", { computerId: randomUUID() }],
  ])("%s is never sent again", async (_, sent) => {
    const { asked, port } = await fakeComputer();
    const { run, record } = await callAt(port);
    record(sent);
    await expect(run()).resolves.toEqual({ kind: "unknown", problem: null });
    expect(asked).toEqual([]);
  });

  it("that may have arrived is unknown when nobody finds out more", async () => {
    const { asked, port } = await fakeComputer((request) => (request.startsWith("PUT") ? 0 : 503));
    const { run, path } = await callAt(port);
    const unknown = { kind: "unknown", problem: "docker_away" };
    await expect(run()).resolves.toEqual(unknown);
    expect(asked).toEqual(["PUT " + path, "GET /status"]);

    const asleep = await fakeComputer();
    const later = await callAt(asleep.port);
    await asleep.close();
    later.record();
    await expect(later.run()).resolves.toEqual(unknown);
  });
});

/** Every call fails once `giveUp` is called, or when its signal aborts. */
function silentDocker() {
  let calls = 0;
  let waiting = Promise.withResolvers<never>();
  const wait = () => {
    calls += 1;
    return waiting.promise;
  };
  const made = (signal?: AbortSignal): Docker => {
    const ask = () => {
      const aborted = Promise.withResolvers<never>();
      const away = () => {
        aborted.reject(new DockerAway("Docker does not answer"));
      };
      signal?.addEventListener("abort", away);
      return Promise.race([wait(), aborted.promise]);
    };
    return {
      until: made,
      imageId: ask,
      volumeLabels: ask,
      createVolume: ask,
      createNetwork: ask,
      findContainer: ask,
      createContainer: ask,
      start: ask,
      removeStopped: ask,
      running: ask,
      labelled: ask,
      removeAll: ask,
    };
  };
  return {
    docker: made(),
    calls: () => calls,
    giveUp: () => {
      waiting.reject(new DockerAway("Docker does not answer"));
      waiting = Promise.withResolvers<never>();
    },
  };
}

const wakeSome = async (docker: Docker, count: number, turn = 60_000) => {
  const workspaceId = await team();
  const host = { ...runtime(), docker, computers: { ...options.computers, turn } };
  const agents = await Promise.all(Array.from({ length: count }, () => make(workspaceId, own)));
  return () =>
    agents.map((it) => wakeUp(host, { ...it, userId: mira.id }, new AbortController().signal));
};

describe("a Docker that accepts and says nothing", () => {
  it("holds up everyone who waits once, and is asked again by the next one", async () => {
    const { docker, calls, giveUp } = silentDocker();
    const start = await wakeSome(docker, 4);
    for (const round of [1, 2]) {
      const waking = Promise.all(start());
      await vi.waitFor(() => {
        expect(calls()).toBe(round);
      }, 10_000);
      // Until all of them stand in line.
      await sleep(500);
      giveUp();
      await expect(waking).resolves.toEqual(
        Array.from({ length: 4 }, () => ({ problem: "docker_away" })),
      );
      expect(calls()).toBe(round);
    }
  });

  it("is given up after a while, and people read what happened", async () => {
    const { docker } = silentDocker();
    const [only] = (await wakeSome(docker, 1, 200))();
    await expect(only).resolves.toEqual({ problem: "docker_slow" });
  });
});

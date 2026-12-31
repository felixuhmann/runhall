import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { COMMAND_MEMORY_MS } from "@company/computer";
import { withLock } from "@company/db";
import { api } from "@company/shared";
import type { Computer } from "@company/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { createRuntime } from "../src/app/create-runtime.ts";
import {
  followCommand,
  sendCommand,
  endCommand,
  endCommands,
} from "../src/modules/computers/commands.service.ts";
import { computerOptions, removeLeftovers } from "../src/modules/computers/host.service.ts";
import type { AgentThread, Host } from "../src/modules/computers/host.service.ts";
import { wake } from "../src/modules/computers/wake.service.ts";
import { attachFile } from "../src/modules/files/computer-files.service.ts";
import type { Sent } from "../src/modules/tools/tool.ts";
import type { Docker } from "../src/platform/docker.ts";
import { dockerClient } from "../src/platform/docker.ts";
import {
  askNew,
  db,
  env,
  found,
  join,
  modelServer,
  options,
  person,
  pickModel,
  stored,
  unrestricted,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

const docker = (...parts: Array<string>) =>
  execFileSync("docker", parts, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

type Place = Parameters<typeof wake>[1];

/** One worker. Tests of a limit on awake computers give their own. */
function worker(chosen: Partial<Host["computers"]> = {}): Host {
  const computers = {
    ...computerOptions({ image: env.COMPUTER_IMAGE ?? "", awake: 20 }),
    ...chosen,
  };
  const runtime = createRuntime({ ...options, computers });
  afterAll(() => Promise.all([runtime.database.close(), runtime.modelFetch.close()]));
  return { ...runtime, computers, docker: dockerClient(env.DOCKER_SOCKET ?? "") };
}

const host = worker();
const never = new AbortController().signal;
let mira: Person;
let ana: Person;

beforeAll(async () => {
  [mira, ana] = await Promise.all([person("Mira"), person("Ana")]);
  // Answers the messages. It has no Docker, so only the tests themselves wake and remove computers.
  await work();
});

const label = async () =>
  "label=runhall.installation=" + (await host.database.installation.dockerLabel());

afterAll(async () => {
  // Nothing of these tests stays, whether they passed or not.
  await unrestricted((tx) => tx.computer.deleteMany());
  // A busy Docker can refuse, and a worker tries again too.
  await vi.waitFor(() => removeLeftovers(host), { timeout: 50_000, interval: 1000 });
  for (const list of [
    ["ps", "--all"],
    ["volume", "ls"],
    ["network", "ls"],
  ]) {
    expect(docker(...list, "--quiet", "--filter", await label())).toBe("");
  }
});

const everyone = { kind: "public" as const, reads: [], edits: [] };

async function agent(
  access: { kind: "private" } | { kind: "public"; reads: Array<string>; edits: Array<string> } = {
    kind: "private",
  },
) {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, ana);
  const model = await pickModel(mira, workspaceId, "works");
  const target = { workspaceId, agentId: randomUUID() };
  await mira.ask(api.agents.create, target, {
    name: "Payroll",
    face: "🧮",
    instructions: "Prepare payroll.",
    skillIds: [],
    model,
    access,
  });
  const place: Place = { ...target, userId: access.kind === "public" ? null : mira.id };
  const thread = (files: Array<string> = []) =>
    askNew(mira, workspaceId, "What is in it?", target.agentId, [], files);
  return { target, place, thread };
}

async function idOf(place: Place) {
  const { agentId, userId } = place;
  const row = await unrestricted((tx) =>
    tx.computer.findFirstOrThrow({ where: { agentId, userId } }),
  );
  return row.id;
}
const nameOf = async (place: Place) => "runhall-" + (await idOf(place));

/** The thread as the worker of its run sees it. `privateTo` is for an Only me thread of a public agent. */
const threadOf = (
  { workspaceId, agentId, userId }: Place,
  { conversationId }: Target,
  privateTo: string | null = null,
): AgentThread => ({
  workspaceId,
  agentId,
  conversationId,
  reader: userId === null ? { agentId, privateTo } : { userId },
});

/** Takes the latest run of a thread, as a worker does. The scripted model gets no further with it. */
async function take({ conversationId }: Target) {
  const { id: runId } = await unrestricted((tx) =>
    tx.run.findFirstOrThrow({ where: { conversationId }, orderBy: { createdAt: "desc" } }),
  );
  const claim = 100;
  await unrestricted((tx) =>
    tx.run.updateMany({ where: { id: runId }, data: { status: "running", claim } }),
  );
  return { conversationId, runId, claim };
}

interface Call {
  command: string;
  id?: string;
  seconds?: number;
  on?: Host;
  signal?: AbortSignal;
  privateTo?: string;
}

/** What the sent events of these runs would say. */
const sentBefore = new Map<string, Sent>();

/** Runs a command as one tool call of the latest run. */
async function send(
  place: Place,
  conversation: Target,
  { command, id = randomUUID(), seconds = 40, on = host, signal = never, privateTo }: Call,
) {
  const { runId } = await take(conversation);
  const isHeld = async () =>
    (await unrestricted((tx) => tx.run.count({ where: { id: runId, status: "running" } }))) === 1;
  return sendCommand(
    on,
    threadOf(place, conversation, privateTo),
    { id, command, seconds },
    {
      job: { ...conversation, runId },
      signal,
      sent: sentBefore.get(runId + id) ?? null,
      markSent: async (detail) => {
        sentBefore.set(runId + id, { runId, detail, at: new Date() });
        return isHeld();
      },
    },
    isHeld,
  );
}

/** Asks about a command of the latest run. */
async function look(place: Place, conversation: Target, id: string) {
  const { runId } = await take(conversation);
  const thread = threadOf(place, conversation);
  return followCommand(host, thread, { runId, id }, 0, never, async () => true);
}

/** As Stop does once it is saved. */
async function endAll(place: Place, runId: string) {
  const row = await unrestricted((tx) =>
    tx.computer.findFirstOrThrow({ where: { agentId: place.agentId, userId: place.userId } }),
  );
  if (row.port !== null) {
    await endCommands(host, { computerId: row.id, port: row.port, runIds: [runId] }, never);
  }
}

async function outputOf(place: Place, conversation: Target, command: string, more?: Partial<Call>) {
  const report = await send(place, conversation, { command, ...more });
  if (report?.kind !== "known") {
    throw new Error(JSON.stringify(report));
  }
  return report.output;
}

const sleepNow = async (place: Place) => void docker("stop", await nameOf(place));

describe.concurrent("the computer of an agent", () => {
  it("keeps files and programs through sleep, an update of the image and into other threads", async () => {
    const { place, thread } = await agent();
    const [first, second] = [await thread(), await thread()];
    await outputOf(
      place,
      first,
      `echo kept > ~/note.txt
       echo "echo 'echo from setup' | sudo tee /usr/local/bin/greet; sudo chmod +x /usr/local/bin/greet" > ~/setup.sh`,
    );
    await expect(outputOf(place, second, "cat ~/note.txt; pwd")).resolves.toBe(
      `kept\n/home/agent/threads/${second.conversationId}\n`,
    );

    await sleepNow(place);
    await expect(outputOf(place, first, "cat ~/note.txt")).resolves.toBe("kept\n");
    const name = await nameOf(place);
    const imageOf = () => docker("inspect", "--format", "{{.Config.Image}} {{.Image}}", name);
    const before = imageOf();

    // An update never interrupts a computer that is awake.
    const updated = worker({ image: env.COMPUTER_IMAGE + "-next" });
    await outputOf(place, first, "true", { on: updated });
    expect(imageOf()).toBe(before);
    await sleepNow(place);
    await expect(outputOf(place, second, "cat ~/note.txt; greet", { on: updated })).resolves.toBe(
      "kept\nfrom setup\n",
    );
    expect(imageOf()).not.toBe(before);
  });

  it("stops the commands of one thread while another one goes on", async () => {
    const { place, thread } = await agent();
    const [stopped, going] = [await thread(), await thread()];
    const id = "a";
    for (const conversation of [stopped, going]) {
      await expect(
        send(place, conversation, { id, command: "echo started; sleep 300", seconds: 0 }),
      ).resolves.toMatchObject({ kind: "known", state: { state: "running" } });
    }
    const { runId } = await take(stopped);
    await endAll(place, runId);
    await expect(look(place, stopped, id)).resolves.toMatchObject({
      state: { state: "stopped", because: "asked" },
      output: "started\n",
    });
    await expect(look(place, going, id)).resolves.toMatchObject({ state: { state: "running" } });
    // A stop is final, also for what was still on its way.
    await expect(
      send(place, stopped, { command: "touch ~/late", seconds: 5 }),
    ).resolves.not.toMatchObject({ state: { state: "ended" } });
    await expect(
      endCommand(
        host,
        threadOf(place, going),
        { runId: (await take(going)).runId, id },
        never,
        async () => true,
      ),
    ).resolves.toMatchObject({ state: { state: "stopped" } });
    await expect(outputOf(place, going, "ls ~")).resolves.not.toContain("late");
  });

  it("goes on with a command whose worker was lost, and does not start it twice", async () => {
    const { place, thread } = await agent();
    const conversation = await thread();
    const id = "a";
    const command = "echo once >> ~/count; sleep 4; cat ~/count";
    const lost = new AbortController();
    const first = send(place, conversation, { id, command, signal: lost.signal });
    first.catch(() => undefined);
    await vi.waitFor(
      () =>
        expect(look(place, conversation, id)).resolves.toMatchObject({
          state: { state: "running" },
        }),
      { timeout: 30_000 },
    );
    lost.abort();
    await expect(first).rejects.toThrow("aborted");
    await expect(send(place, conversation, { id, command, on: worker() })).resolves.toMatchObject({
      state: { state: "ended", exitCode: 0 },
      output: "once\n",
    });
  });

  it("never runs a command again once nobody knows what became of it", async () => {
    const { target, place, thread } = await agent();
    const conversation = await thread();
    const [id, command] = ["a", "echo ran >> ~/count; cat ~/count"];
    await expect(send(place, conversation, { id, command })).resolves.toMatchObject({
      output: "ran\n",
    });
    // The computer forgets a command after a day or later.
    await outputOf(place, conversation, "find ~/.runhall/runs -name 'a.*' -delete");
    const { runId } = await take(conversation);
    const sent = sentBefore.get(runId + id);
    if (sent) {
      sentBefore.set(runId + id, { ...sent, at: new Date(Date.now() - COMMAND_MEMORY_MS) });
    }
    const unknown = { kind: "unknown", problem: null };
    await expect(send(place, conversation, { id, command })).resolves.toEqual(unknown);
    await expect(outputOf(place, conversation, "cat ~/count")).resolves.toBe("ran\n");

    const other = { id: "b", command };
    await send(place, conversation, other);
    const name = await nameOf(place);
    docker("rm", "--force", name);
    docker("volume", "rm", name);
    await expect(send(place, conversation, other)).resolves.toEqual({
      kind: "unknown",
      problem: "lost",
    });
    await mira.ask(api.computers.reset, target, null);
    await expect(send(place, conversation, other)).resolves.toEqual(unknown);
    await expect(outputOf(place, conversation, "ls ~")).resolves.not.toContain("count");
  });

  it("shows why its setup failed with the next command", async () => {
    const { place, thread } = await agent();
    const conversation = await thread();
    await outputOf(place, conversation, "echo 'echo setup-broken; exit 1' > ~/setup.sh");
    // A new container runs it again.
    docker("rm", "--force", await nameOf(place));
    await expect(outputOf(place, conversation, "whoami")).resolves.toMatch(
      /setup-broken.*agent\n$/su,
    );
  });

  it("holds no secret of Runhall and reaches neither its database nor Docker", async () => {
    const { place, thread } = await agent();
    const target = await thread();
    await outputOf(place, target, "true");
    const everything = await outputOf(
      place,
      target,
      String.raw`sudo cat /proc/[0-9]*/environ | tr '\0' '\n' | sort -u; ls /var/run/docker.sock; mount`,
    );
    for (const secret of [env.AUTH_SECRET, env.ENCRYPTION_KEY, env.DATABASE_URL]) {
      expect(everything).not.toContain(secret);
    }
    expect(everything).toContain("cannot access '/var/run/docker.sock'");

    const ports = [new URL(env.DATABASE_URL).port, new URL(modelServer.origin).port];
    const gateway = docker(
      "network",
      "inspect",
      "--format",
      "{{(index .IPAM.Config 0).Gateway}}",
      await nameOf(place),
    );
    // Docker Desktop gives the machine itself this name.
    for (const machine of [gateway || "198.18.0.1", "host.docker.internal", "192.168.0.1"]) {
      for (const port of ports) {
        const tried = `timeout 3 bash -c 'echo > /dev/tcp/${machine}/${port}' && echo open || echo closed`;
        await expect(outputOf(place, target, tried)).resolves.toMatch(/closed\n$/u);
      }
    }
  });

  it("is one container, however many workers wake it at once", async () => {
    const { place } = await agent();
    const others = [host, worker(), worker()];
    const awake = await Promise.all(others.map((it) => wake(it, place, never)));
    expect(new Set(awake.map((it) => ("port" in it ? it.port : it.problem))).size).toBe(1);
    const filter = "label=runhall.computer=" + (await idOf(place));
    expect(docker("ps", "--quiet", "--filter", filter).split("\n")).toHaveLength(1);
  });

  it("stays off when its volume is gone, until a person starts with an empty one", async () => {
    const { target, place, thread } = await agent();
    const conversation = await thread();
    await outputOf(place, conversation, "echo gone > ~/note.txt");
    const name = await nameOf(place);
    docker("rm", "--force", name);
    docker("volume", "rm", name);

    const lost = { kind: "off", problem: "lost" };
    for (const _ of [1, 2]) {
      await expect(send(place, conversation, { command: "ls ~" })).resolves.toEqual(lost);
    }
    expect(docker("volume", "ls", "--quiet", "--filter", "name=" + name)).toBe("");
    await expect(mira.ask(api.computers.read, target, null)).resolves.toEqual({ state: "lost" });

    // One like Docker makes by itself is not the old one either.
    docker("volume", "create", name);
    await expect(send(place, conversation, { command: "ls ~" })).resolves.toEqual(lost);

    await mira.ask(api.computers.reset, target, null);
    await expect(outputOf(place, conversation, "ls ~")).resolves.not.toContain("note.txt");
  });

  it("starts the next one only when another one is asleep", async () => {
    // Alone in its Docker, because the others here are awake too.
    const { database } = host;
    const label = randomUUID();
    const strict = (patience: number, chosen: Partial<Host["computers"]> = {}): Host => {
      const it = worker({ awake: 1, patience, ...chosen });
      const installation = {
        ...it.database.installation,
        dockerLabel: () => Promise.resolve(label),
      };
      return { ...it, database: { ...it.database, installation } };
    };
    const [first, second, third] = await Promise.all(
      Array.from({ length: 3 }, async () => (await agent()).place),
    );
    if (!first || !second || !third) {
      throw new Error("Three agents were made");
    }
    try {
      await expect(wake(strict(0), first, never)).resolves.toHaveProperty("port");
      await expect(wake(strict(0), second, never)).resolves.toEqual({ problem: "too_many_awake" });
      const waiting = wake(strict(60_000), second, never);
      await vi.waitFor(async () => {
        const row = await unrestricted((tx) =>
          tx.computer.findFirst({ where: { agentId: second.agentId } }),
        );
        expect(row?.problem).toBe("too_many_awake");
      });
      await sleepNow(first);
      await expect(waiting).resolves.toHaveProperty("port");

      // One that nobody has used for a while makes room by itself, and of two the one that rested longer.
      await expect(wake(strict(0, { rest: 1 }), third, never)).resolves.toHaveProperty("problem");
      const names = await Promise.all([first, second, third].map(nameOf));
      const running = () =>
        names.map((it) => docker("ps", "--quiet", "--filter", "name=" + it) !== "");
      expect(running()).toEqual([false, true, false]);
      await expect(wake(strict(60_000, { rest: 1 }), third, never)).resolves.toHaveProperty("port");
      expect(running()).toEqual([false, false, true]);
      // Both have rested long enough then, and one of them for longer in whole seconds.
      await sleep(2000);
      await expect(wake(strict(0, { awake: 2 }), first, never)).resolves.toHaveProperty("port");
      await sleep(2000);
      const two = { awake: 2, rest: 1 };
      await expect(wake(strict(60_000, two), second, never)).resolves.toHaveProperty("port");
      expect(running()).toEqual([true, true, false]);
    } finally {
      await removeLeftovers({
        docker: host.docker,
        database: {
          ...database,
          installation: { ...database.installation, dockerLabel: () => Promise.resolve(label) },
          computers: { existing: () => Promise.resolve(new Set()) },
        },
      });
    }
  });

  it("gets the files of a message once, apart from its own, and gives files back", async () => {
    const { target, place, thread } = await agent();
    const { workspaceId } = target;
    const names = ["Pay roll; $(touch hacked) 'ü'.csv", "../../up.txt"];
    const sent = await Promise.all(
      names.map((name) => mira.upload(workspaceId, name, "content of " + name)),
    );
    const conversation = await thread(sent.map(({ id }) => id));
    const [first, second] = sent.map(({ id, name }) => `inputs/${id.slice(0, 8)}/${name}`);
    await expect(outputOf(place, conversation, "ls -1; ls ~; cat inputs/*/up.txt")).resolves.toBe(
      `inputs\nthreads\ncontent of ${names[1]}`,
    );
    const files = await outputOf(place, conversation, "find . -type f");
    expect(files.split("\n").toSorted()).toEqual(["", "./" + first, "./" + second].toSorted());

    // What the agent did with its copy stays, and so does what it made itself.
    await outputOf(place, conversation, `echo changed > ${second}; echo important > report.csv`);
    const more = await mira.upload(workspaceId, "report.csv", "replacement");
    const words = { id: randomUUID(), text: "Too", skills: [], files: [more.id] };
    await mira.ask(api.conversations.say, conversation, words);
    await expect(
      outputOf(place, conversation, `cat ${second} report.csv inputs/*/report.csv`),
    ).resolves.toBe("changed\nimportant\nreplacement");

    // A worker was lost after the copy arrived and before it said so.
    await unrestricted((tx) =>
      tx.file.updateMany({ where: { id: { in: [more.id] } }, data: { copiedTo: null } }),
    );
    await outputOf(place, conversation, "echo mine > inputs/*/report.csv");
    await unrestricted((tx) =>
      tx.file.updateMany({ where: { id: { in: [more.id] } }, data: { copiedTo: null } }),
    );
    await expect(outputOf(place, conversation, "cat inputs/*/report.csv")).resolves.toBe("mine\n");

    const attach = (path: string, id = randomUUID()) =>
      attachFile(host, threadOf(place, conversation), { id, path }, never);
    const id = randomUUID();
    for (const _ of [1, 2]) {
      await expect(attach("report.csv", id)).resolves.toEqual({
        file: { id, name: "report 2.csv", size: 10 },
      });
    }
    const download = { workspaceId, fileId: id };
    await expect(
      mira.call(api.files.download, download, null).then((answer) => answer.text()),
    ).resolves.toBe("important\n");
    await expect(attach("nothing.txt")).resolves.toHaveProperty("refused");
    await outputOf(place, conversation, "truncate -s 25000001 large.bin");
    await expect(attach("large.bin")).resolves.toEqual({
      refused: "This file is larger than 25 MB, so it cannot be attached.",
    });
  });

  it("of a public agent takes files from an Only me thread and gives some back to it alone", async () => {
    const { target, place } = await agent(everyone);
    const { workspaceId, agentId } = target;
    const file = await ana.upload(workspaceId, "notes.txt", "only for Ana");
    const conversation = await askNew(ana, workspaceId, "What is it?", agentId, [], [file.id]);
    const alone = { privateTo: ana.id };
    await expect(
      outputOf(place, conversation, "cat inputs/*/notes.txt; echo reply > reply.txt", alone),
    ).resolves.toBe("only for Ana");

    const thread = threadOf(place, conversation, ana.id);
    const id = randomUUID();
    await expect(attachFile(host, thread, { id, path: "reply.txt" }, never)).resolves.toEqual({
      file: { id, name: "reply.txt", size: 6 },
    });
    const readers = [ana, mira].map((it) =>
      it.call(api.files.download, { workspaceId, fileId: id }, null),
    );
    expect((await Promise.all(readers)).map(({ status }) => status)).toEqual([200, 404]);
  });
});

const awake = (who: Person, target: { workspaceId: string; agentId: string }) =>
  vi.waitFor(
    async () => {
      const seen = await who.ask(api.computers.read, target, null);
      expect(seen).toMatchObject({ state: "awake" } satisfies Partial<Computer>);
      return seen;
    },
    { timeout: 45_000, interval: 200 },
  );

/** Does something while the start of a computer waits for its turn. */
async function whileWaiting<T>(
  start: () => Promise<T>,
  change: () => void | Promise<void>,
): Promise<T> {
  const { waiting } = await withLock(env.DATABASE_URL, "runhall computers", async () => {
    const started = start();
    started.catch(() => undefined);
    await vi.waitFor(async () => {
      const waits = await db.$queryRaw<Array<unknown>>`
        SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
      expect(waits).toHaveLength(1);
    }, 10_000);
    await change();
    return { waiting: started };
  });
  return waiting;
}

type Step = "createVolume" | "createNetwork" | "createContainer" | "removeStopped" | "start";

/** Wakes a computer with a worker that is lost right before or right after a step in Docker. */
async function loseWorker(place: Place, step: Step, when: "before" | "after", on: Host) {
  const lost = new AbortController();
  const at = async <T>(name: Step, work: () => Promise<T>) => {
    if (name !== step) {
      return work();
    }
    if (when === "after") {
      await work();
    }
    lost.abort();
    throw new Error("The worker is gone");
  };
  const wrap = (it: Docker): Docker => ({
    ...it,
    until: (signal) => wrap(it.until(signal)),
    createVolume: (...options) => at("createVolume", () => it.createVolume(...options)),
    createNetwork: (...options) => at("createNetwork", () => it.createNetwork(...options)),
    createContainer: (...options) => at("createContainer", () => it.createContainer(...options)),
    removeStopped: (...options) => at("removeStopped", () => it.removeStopped(...options)),
    start: (...options) => at("start", () => it.start(...options)),
  });
  const waking = wake({ ...on, docker: wrap(on.docker) }, place, lost.signal);
  await expect(waking, `${when} ${step}`).rejects.toThrow();
}

describe("a worker that wakes a computer", () => {
  it("finds a home folder that is lost while it waits for its turn", async () => {
    const { place, thread } = await agent();
    const conversation = await thread();
    await outputOf(place, conversation, "echo kept > ~/note.txt");
    const name = await nameOf(place);
    docker("stop", name);
    const report = await whileWaiting(
      () => send(place, conversation, { command: "cat ~/note.txt" }),
      () => {
        docker("rm", name);
        docker("volume", "rm", name);
      },
    );
    expect(report).toEqual({ kind: "off", problem: "lost" });
  });

  it("never starts on a volume that Docker made by itself", async () => {
    const { target, place, thread } = await agent();
    await outputOf(place, await thread(), "true");
    const name = await nameOf(place);
    docker("rm", "--force", name);
    const wrap = (it: Docker): Docker => ({
      ...it,
      until: (signal) => wrap(it.until(signal)),
      createContainer: async (...options) => {
        docker("volume", "rm", name);
        await it.createContainer(...options);
      },
    });
    for (const on of [{ ...host, docker: wrap(host.docker) }, host]) {
      await expect(wake(on, place, never)).resolves.toEqual({ problem: "lost" });
      expect(docker("ps", "--quiet", "--filter", "name=" + name)).toBe("");
    }
    await expect(mira.ask(api.computers.read, target, null)).resolves.toEqual({ state: "lost" });
  });

  it("sends nothing for a run that was stopped meanwhile", async () => {
    const { place, thread } = await agent();
    const conversation = await thread();
    const { runId } = await take(conversation);
    const report = await whileWaiting(
      () => send(place, conversation, { command: "touch ~/late" }),
      async () => {
        await mira.ask(api.runs.stop, conversation, { runId });
        await endAll(place, runId);
      },
    );
    expect(report).toBeNull();
    await expect(outputOf(place, conversation, "ls ~")).resolves.not.toContain("late");
  });

  it("goes on with a new computer wherever another worker was lost", async () => {
    const { place, thread } = await agent();
    const conversation = await thread();
    const steps = ["createVolume", "createNetwork", "createContainer", "start"] as const;
    for (const step of steps) {
      for (const when of ["before", "after"] as const) {
        await loseWorker(place, step, when, host);
        await expect(
          outputOf(place, conversation, "ls ~; echo old > ~/note.txt"),
        ).resolves.not.toContain("note.txt");
        // As when a person starts with an empty one, while everything of the old one is still there.
        await unrestricted((tx) =>
          tx.computer.updateMany({
            where: { agentId: place.agentId },
            data: { homeCreatedAt: null },
          }),
        );
      }
    }
  }, 120_000);

  it("keeps the home folder wherever another worker was lost during an update", async () => {
    const { place, thread } = await agent();
    const conversation = await thread();
    await outputOf(place, conversation, "echo kept > ~/note.txt");
    const updated = worker({ image: env.COMPUTER_IMAGE + "-next" });
    const lost = (["removeStopped", "createContainer", "start"] as const).flatMap((step) =>
      (["before", "after"] as const).map((when) => ({ step, when })),
    );
    for (const [index, { step, when }] of lost.entries()) {
      docker("stop", await nameOf(place));
      const on = index % 2 === 0 ? updated : host;
      await loseWorker(place, step, when, on);
      await expect(outputOf(place, conversation, "cat ~/note.txt", { on })).resolves.toBe("kept\n");
    }
  }, 120_000);
});

describe("a worker with Docker", () => {
  it("removes what belongs to nobody any more, also when Docker was away at that moment", async () => {
    const { target, place } = await agent();
    const { workspaceId } = target;
    await mira.ask(api.agents.share, target, { userIds: [ana.id] });
    const other = await agent();
    const places = [place, { ...place, userId: ana.id }, other.place];
    await Promise.all(places.map((it) => wake(host, it, never)));
    const names = await Promise.all(places.map(nameOf));
    const left = () => {
      const all = docker("ps", "--all", "--format", "{{.Names}}").split("\n");
      return names.map((name) => all.includes(name));
    };

    await mira.ask(api.agents.stopSharing, { ...target, userId: ana.id }, null);
    const away = { ...host, docker: dockerClient("/nonexistent/docker.sock") };
    await expect(removeLeftovers(away)).rejects.toThrow("Docker does not answer");
    expect(left()).toEqual([true, true, true]);
    // Two workers can be at it at once.
    await Promise.all([removeLeftovers(host), removeLeftovers(host)]);
    expect(left()).toEqual([true, false, true]);

    await mira.ask(api.agents.delete, target, null);
    await mira.ask(api.workspaces.delete, { workspaceId: other.target.workspaceId }, null);
    await removeLeftovers(host);
    expect(left()).toEqual([false, false, false]);
    for (const list of ["volume", "network"]) {
      const all = docker(list, "ls", "--format", "{{.Name}}").split("\n");
      expect(names.filter((name) => all.includes(name))).toEqual([]);
    }
    expect((await stored(workspaceId)).computers).toEqual([]);
  });

  it("wakes a computer for a person", async () => {
    await work({ computers: host.computers }, host.docker);
    const { target } = await agent(everyone);
    await mira.ask(api.computers.wake, target, null);
    await awake(mira, target);
    // The size of its files comes a moment later.
    await vi.waitFor(async () => {
      await expect(awake(ana, target)).resolves.toEqual({
        state: "awake",
        homeBytes: expect.any(Number),
      });
    }, 20_000);
  });
});

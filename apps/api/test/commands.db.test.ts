import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { Conversation, ToolRule } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { readZip } from "../src/modules/skills/zip.rules.ts";
import { dockerClient } from "../src/platform/docker.ts";
import {
  agentWithComputer,
  controlServer,
  giveComputer,
  NO_DOCKER,
  run,
  steps,
} from "./control-server.ts";
import type { ControlServer } from "./control-server.ts";
import {
  askNew,
  browser,
  join,
  options,
  outcome,
  PASSWORD,
  person,
  read,
  requestsAbout,
  say,
  startApp,
  stop,
  stored,
  unrestricted,
  untilDelivered,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { addAgent, addSkill, edit, unique } from "./skill-harness.ts";

// Agents and a stand-in for the computer. See agent-computers.computer.test.ts for a real one.

let mira: Person;
let ana: Person;

beforeAll(async () => {
  [mira, ana] = await Promise.all([person("Mira"), person("Ana")]);
  // A command that goes on keeps a place of its worker, and these tests have many at once.
  await work({}, dockerClient(NO_DOCKER));
  await work({}, dockerClient(NO_DOCKER));
});

async function office() {
  const computer = await controlServer();
  const { workspaceId, agentId, model, home } = await agentWithComputer(mira, computer);
  const ask = (...calls: Parameters<typeof steps>) =>
    askNew(mira, workspaceId, steps(...calls), agentId);
  const setRule = (tool: string, rule: ToolRule, base: ToolRule = "on") =>
    mira.ask(api.agentTools.set, { workspaceId, agentId, tool }, { rule, base });
  return { computer, workspaceId, agentId, model, home, ask, setRule };
}

/** What people see of the calls that changed something. */
const changes = ({ events }: Conversation) =>
  events.flatMap((event) =>
    event.kind !== "learned" && "change" in event && event.change ? [event.change] : [],
  );
const changesOf = async (target: Target) => changes(await untilRun(mira, target, "complete"));

const seen = z.object({
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
});
/** What the model got back from its calls, oldest first. */
async function toldIn(target: Target): Promise<Array<string>> {
  const { events } = await untilRun(mira, target, "complete");
  const question = events[0]?.kind === "question" ? events[0].text : "";
  const { body } = requestsAbout(JSON.stringify(question).slice(1, -1)).at(-1) ?? {};
  return seen
    .parse(body)
    .messages.flatMap(({ role, content }) => (role === "tool" ? [String(content)] : []));
}

const until = (check: () => void | Promise<void>) =>
  vi.waitFor(check, { timeout: 15_000, interval: 50 });
const untilStarted = (computer: ControlServer, command: string) =>
  until(() => expect(computer.started).toContain(command));

const attach = (path: string) => ({ name: "attach_file", input: { path } });
const names = (tools: Array<{ tool: string }>) => tools.map(({ tool }) => tool);

const hand = (task: object) => ({ name: "delegate", input: { tasks: [task] } });

/** Two commands that go on after the answer. */
async function left() {
  const its = await office();
  const target = await its.ask([run("make", 0), run("make more", 0)]);
  await untilRun(mira, target, "complete");
  const at = { ...target, commandId: "2-1" };
  const look = () => mira.ask(api.commands.read, at, null);
  return { ...its, target, at, look };
}

describe.concurrent("a command of an agent", () => {
  it("does not hide what a task asks meanwhile", async () => {
    const { computer, ask } = await office();
    const question = "Which month closes the books?";
    const asks = { name: "ask_person", input: { questions: [{ question, choices: [] }] } };
    const target = await ask([hand({ title: "Asks", task: steps([asks]) }), run("make")]);
    await untilStarted(computer, "make");
    await until(async () =>
      expect((await read(mira, target)).tasks).toMatchObject([
        { state: "waiting", reason: "request" },
      ]),
    );
    // The question came while a call was open, so nobody heard it.
    await untilDelivered(target);
    const reports = async () =>
      (await read(mira, target)).events.filter(({ kind }) => kind === "results");
    await expect(reports()).resolves.toEqual([]);
    computer.end("make");
    await until(async () => expect(await reports()).toHaveLength(1));
    await untilRun(mira, target, "complete");
    await untilDelivered(target);
    await expect(reports()).resolves.toHaveLength(1);
    const heard = requestsAbout(`1. ${question}`);
    expect(heard).toHaveLength(1);
  });

  it("runs on its computer, and the model and the people read what came of it", async () => {
    const { computer, workspaceId, ask, home } = await office();
    const target = await ask([run("echo hi"), run("echo there")]);
    await expect(changesOf(target)).resolves.toEqual([
      { kind: "command", id: "2-1", command: "echo hi", outcome: { kind: "ended", exitCode: 0 } },
      {
        kind: "command",
        id: "2-2",
        command: "echo there",
        outcome: { kind: "ended", exitCode: 0 },
      },
    ]);
    await expect(toldIn(target)).resolves.toEqual([
      "Exit code 0. Its full output is in ~/log.\n\nhi\n",
      "Exit code 0. Its full output is in ~/log.\n\nthere\n",
    ]);
    const { log, computers } = await stored(workspaceId);
    const detail = { computerId: computers[0]?.id, home };
    expect(log.filter(({ kind }) => kind === "sent").map(({ content }) => content)).toMatchObject([
      { detail },
      { detail },
    ]);
    expect(computer.started).toEqual(["echo hi", "echo there"]);
  });

  it("goes on when it takes long, and the agent can wait for it as often as it likes", async () => {
    const { computer, ask } = await office();
    const check = { name: "check_command", input: { id: "2-1", wait: 0 } };
    const wait = { name: "check_command", input: { id: "2-1" } };
    const target = await ask([run("make", 0)], ...Array.from({ length: 6 }, () => [check]), [wait]);
    await untilStarted(computer, "make");
    computer.write("make", "one\n");
    await until(async () => {
      const { run: now } = await read(mira, target);
      expect(now.draft?.command).toMatchObject({ id: "2-1", command: "make", output: "one\n" });
    });
    computer.write("make", "two\n");
    computer.end("make", 2);
    const told = await toldIn(target);
    expect(told).toHaveLength(8);
    expect(told[0]).toContain("The command is still running. Its ID is 2-1.");
    expect(told.at(-1)).toBe("Exit code 2. Its full output is in ~/log.\n\none\ntwo\n");
    expect((await changesOf(target)).at(-1)).toEqual({
      kind: "command",
      id: "2-1",
      command: "make",
      outcome: { kind: "ended", exitCode: 2 },
    });
    expect((await read(mira, target)).run.draft).toBeNull();
    expect(computer.started).toEqual(["make"]);
  });

  it("can be stopped by the agent, and only from the thread that ran it", async () => {
    const { computer, ask } = await office();
    const end = { name: "stop_command", input: { id: "2-1" } };
    const target = await ask([run("make", 0)], [end]);
    expect((await changesOf(target)).map((it) => it.kind === "command" && it.outcome)).toEqual([
      { kind: "running" },
      { kind: "stopped", because: "asked" },
    ]);
    const other = await ask([{ name: "check_command", input: { id: "9-1" } }, end]);
    await expect(toldIn(other)).resolves.toEqual([
      "This thread has sent no command with this ID.",
      "This thread has sent no command with this ID.",
    ]);
    await expect(changesOf(other)).resolves.toEqual([]);
    expect(computer.asked.filter((it) => it.startsWith("DELETE"))).toHaveLength(1);
  });

  it("finds the files of the people in its folder, and the model knows where", async () => {
    const { computer, workspaceId, agentId } = await office();
    const file = await mira.upload(workspaceId, "sales.csv", new Uint8Array([1, 2, 3]));
    const question = steps([run("echo hi")]);
    const target = await askNew(mira, workspaceId, question, agentId, [], [file.id]);
    await untilRun(mira, target, "complete");
    const [[path, bytes] = []] = computer.files;
    expect(bytes).toEqual(Buffer.from([1, 2, 3]));
    const words = JSON.stringify(requestsAbout(target.conversationId).at(-1)?.body);
    const [folder, inputs] = path?.split(/(?<=threads\/[^/]+)\//u) ?? [];
    expect(words).toContain(`~/${folder}/`);
    expect(words).toContain(inputs);
    const asked = computer.asked.map((it) => it.split("?")[0]);
    expect(asked.indexOf("PUT /files")).toBeLessThan(
      asked.findIndex((it) => it?.startsWith("PUT /runs")),
    );
  });
});

describe.concurrent("Stop", () => {
  it("ends the commands of the thread and of tasks below, and leaves other threads alone", async () => {
    const { computer, ask } = await office();
    const task = { title: "Build", task: steps([run("make task")]) };
    const target = await ask(
      [run("make early", 0)],
      [{ name: "delegate", input: { tasks: [task] } }],
      [run("make")],
    );
    const other = await ask([run("make other")]);
    for (const command of ["make task", "make", "make other"]) {
      await untilStarted(computer, command);
    }
    computer.write("make", "half\n");
    await until(async () => {
      expect((await read(mira, target)).run.draft?.command?.output).toBe("half\n");
    });
    const stopped = await stop(mira, target);
    expect(stopped.run.status).toBe("stopped");
    expect(stopped.events.at(-1)).toMatchObject({
      kind: "stopped",
      change: { id: "7-1", command: "make", outcome: { kind: "stopped", because: "asked" } },
    });
    const position = String(stopped.events.at(-1)?.position);
    await expect(
      mira.ask(api.conversations.readStepResults, { ...target, position }, null),
    ).resolves.toEqual({
      results: ["half\n"],
    });
    await until(() => {
      for (const command of ["make early", "make task", "make"]) {
        expect(computer.stateOf(command)).toBe("stopped");
      }
    });
    expect(computer.stateOf("make other")).toBe("running");
    computer.end("make other");
    await untilRun(mira, other, "complete");
  });

  it("ends what tasks left running, also when they have finished", async () => {
    const { computer, ask } = await office();
    const inner = { title: "Inner", task: steps([run("make inner", 0)]) };
    const outer = { title: "Outer", task: steps([run("make outer", 0)], [hand(inner)]) };
    const target = await ask([hand(outer)]);
    // Each task wakes the one above it, one after the other.
    await vi.waitFor(
      async () => {
        const { run: now, tasks } = await read(mira, target);
        expect([now.status, ...tasks.map(({ state }) => state)]).toEqual(["complete", "complete"]);
      },
      { timeout: 45_000, interval: 100 },
    );
    await say(mira, target, steps([run("make")]));
    await untilStarted(computer, "make");
    for (const command of ["make outer", "make inner"]) {
      expect(computer.stateOf(command)).toBe("running");
    }
    await stop(mira, target);
    await until(() => {
      for (const command of ["make outer", "make inner", "make"]) {
        expect(computer.stateOf(command)).toBe("stopped");
      }
    });
  });

  it("holds also when the computer does not answer at first", async () => {
    const { computer, ask } = await office();
    const target = await ask([run("make", 0)]);
    await untilRun(mira, target, "complete");
    await say(mira, target, steps([run("make again")]));
    await untilStarted(computer, "make again");
    // As many as the look at the command and the first tries of Stop get.
    computer.fail(3);
    await stop(mira, target);
    await vi.waitFor(() => {
      for (const command of ["make again", "make"]) {
        expect(computer.stateOf(command)).toBe("stopped");
      }
    }, 30_000);
  });

  it("happens to the private threads of a member who leaves", async () => {
    const { computer, workspaceId, model } = await office();
    await join(mira, workspaceId, ana);
    const agentId = randomUUID();
    await mira.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name: "Helpdesk",
        face: "🛟",
        instructions: "Help.",
        model,
        skillIds: [],
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    await giveComputer({ workspaceId, agentId, userId: null }, computer.port);
    await askNew(ana, workspaceId, steps([run("make for Ana")]), agentId);
    await askNew(mira, workspaceId, steps([run("make for Mira")]), agentId);
    await untilStarted(computer, "make for Ana");
    await untilStarted(computer, "make for Mira");
    await mira.ask(api.people.remove, { workspaceId, userId: ana.id }, null);
    await until(() => expect(computer.stateOf("make for Ana")).toBe("stopped"));
    expect(computer.stateOf("make for Mira")).toBe("running");
    computer.end("make for Mira");
  });
});

describe.concurrent("a command that outlives its run", () => {
  it("shows how it stands now, and ends alone when a person stops it", async () => {
    const { computer, target, at, look } = await left();
    computer.write("make", "half\n");
    await expect(look()).resolves.toEqual({ outcome: { kind: "running" }, output: "half\n" });
    const stopped = { outcome: { kind: "stopped", because: "asked" }, output: "half\n" };
    await expect(mira.ask(api.commands.stop, at, null)).resolves.toEqual(stopped);
    await expect(look()).resolves.toEqual(stopped);
    expect(computer.stateOf("make more")).toBe("running");
    computer.end("make more", 3);
    await expect(
      mira.ask(api.commands.read, { ...target, commandId: "2-2" }, null),
    ).resolves.toEqual({ outcome: { kind: "ended", exitCode: 3 }, output: "" });
  });

  it("is only for people who see the thread, and only a command", async () => {
    const { computer, ask, workspaceId, at } = await left();
    await join(mira, workspaceId, ana);
    for (const endpoint of [api.commands.read, api.commands.stop]) {
      expect((await ana.call(endpoint, at, null)).status).toBe(404);
      const none = { ...at, commandId: "../2-1" };
      expect((await mira.call(endpoint, none, null)).status).toBe(404);
    }
    computer.files.set("a.txt", Buffer.from("a"));
    const other = await ask([attach("~/a.txt")]);
    await untilRun(mira, other, "complete");
    expect((await mira.call(api.commands.read, { ...other, commandId: "2-1" }, null)).status).toBe(
      404,
    );
    expect(computer.stateOf("make")).toBe("running");
  });

  it("is unknown once its computer sleeps, and not while the computer is only busy", async () => {
    const { computer, at, look } = await left();
    computer.fail(1);
    expect((await mira.call(api.commands.read, at, null)).status).toBe(500);
    await expect(look()).resolves.toMatchObject({ outcome: { kind: "running" } });
    computer.close();
    await expect(look()).resolves.toEqual({
      outcome: { kind: "unknown", problem: null },
      output: "",
    });
  });
});

describe.concurrent("the settings of an agent", () => {
  it("have it ask first, and the card shows the command as it will run", async () => {
    const { computer, workspaceId, ask, setRule } = await office();
    await setRule("run_command", "ask");
    const command = 'echo "a  b"\n# and more';
    const target = await ask([run(command)]);
    const { requests } = await untilRun(mira, target, "complete");
    expect(requests).toMatchObject([{ title: "Run a command", kind: "approval", state: "open" }]);
    const requestId = requests[0]?.id ?? "";
    await expect(
      mira.ask(api.requests.readContent, { workspaceId, requestId }, null),
    ).resolves.toEqual({ kind: "command", command });
    expect(computer.asked).toEqual([]);
    await mira.ask(
      api.requests.decide,
      { workspaceId, requestId },
      { decision: "allow", allowance: "once" },
    );
    await untilStarted(computer, command);
    await until(async () => {
      const [card] = (await read(mira, target)).requests;
      expect(card).toMatchObject({ state: "allowed", isDone: true });
      expect(card?.result).toBe(`"a  b"\n# and more\n`);
    });
    expect(computer.started).toEqual([command]);
  });

  it("close the card of an allowed command that Stop ended", async () => {
    const { computer, workspaceId, ask, setRule } = await office();
    await setRule("run_command", "ask");
    const target = await ask([run("make")]);
    const { requests } = await untilRun(mira, target, "complete");
    const place = { workspaceId, requestId: requests[0]?.id ?? "" };
    await mira.ask(api.requests.decide, place, { decision: "allow", allowance: "once" });
    await untilStarted(computer, "make");
    computer.write("make", "half");
    await until(async () => {
      expect((await read(mira, target)).run.draft?.command?.output).toBe("half");
    });
    const { requests: cards } = await stop(mira, target);
    expect(cards).toMatchObject([{ state: "allowed", isDone: true, result: "half" }]);
    await until(() => expect(computer.stateOf("make")).toBe("stopped"));
    await say(mira, target, "Go on");
    await untilRun(mira, target, "complete");
    expect(computer.started).toEqual(["make"]);
  });

  it("finish an allowed command also when its output is no text", async () => {
    const { computer, ask, setRule } = await office();
    await setRule("run_command", "ask");
    const target = await ask([run("make")]);
    const { requests } = await untilRun(mira, target, "complete");
    const place = { workspaceId: target.workspaceId, requestId: requests[0]?.id ?? "" };
    await mira.ask(api.requests.decide, place, { decision: "allow", allowance: "once" });
    await untilStarted(computer, "make");
    computer.write("make", "a\0\u0007b\uD800");
    computer.end("make");
    await until(async () => {
      const [card] = (await read(mira, target)).requests;
      expect(card).toMatchObject({ state: "allowed", isDone: true });
      expect(card?.result).toMatch(/^ab.$/u);
    });
    await untilRun(mira, target, "complete");
  });

  it("switch it off, and the tools that look at a command with it", async () => {
    const { computer, ask, setRule } = await office();
    const target = await ask([run("make", 0)]);
    await untilRun(mira, target, "complete");
    await setRule("run_command", "off");
    await setRule("attach_file", "off");
    const { length } = computer.asked;
    const input = { id: "2-1" };
    const calls = [
      run("echo hi"),
      attach("a.txt"),
      { name: "check_command", input },
      { name: "stop_command", input },
    ];
    const other = steps(calls);
    await say(mira, target, other);
    await untilRun(mira, target, "complete");
    const { body } = requestsAbout(JSON.stringify(other).slice(1, -1)).at(-1) ?? {};
    const { messages } = seen.parse(body);
    const told = messages.slice(-calls.length).map(({ content }) => content);
    for (const [index, { name }] of calls.entries()) {
      expect(String(told[index])).toContain(`unavailable tool '${name}'`);
    }
    expect(computer.asked).toHaveLength(length);
    computer.end("make");
  });

  it("refuse a command with characters that nobody sees", async () => {
    const { computer, ask } = await office();
    const target = await ask([run("echo hi \u001b[2K")], [run("echo \u202Ehi")]);
    await untilRun(mira, target, "complete");
    expect(computer.started).toEqual([]);
  });

  it("name the computer only on a server that has them", async () => {
    const { workspaceId, agentId } = await office();
    const place = { workspaceId, agentId };
    expect(names(await mira.ask(api.agentTools.list, place, null))).toEqual(
      expect.arrayContaining(["run_command", "attach_file"]),
    );
    const visitor = browser(startApp({ ...options, computers: null }));
    await visitor.send("POST", "/api/auth/sign-in/email", {
      email: mira.email,
      password: PASSWORD,
    });
    const without = names(await visitor.ask(api.agentTools.list, place, null));
    expect(without).not.toContain("run_command");
    expect(without).not.toContain("attach_file");
  });
});

/** Two agents of Mira, each with a computer of its own. */
async function two() {
  const its = await office();
  const { workspaceId, model } = its;
  const other = { computer: await controlServer(), agentId: randomUUID() };
  await mira.ask(
    api.agents.create,
    { workspaceId, agentId: other.agentId },
    {
      name: "Research",
      face: "📊",
      instructions: "Count.",
      model,
      skillIds: [],
      access: { kind: "private" },
    },
  );
  const place = { workspaceId, agentId: other.agentId, userId: mira.id };
  await giveComputer(place, other.computer.port);
  its.computer.files.set("may.csv", Buffer.from("a,1"));
  return { ...its, other };
}
/** The files that a computer has in the folder of a thread, without the short ID of each. */
const inputs = ({ files }: ControlServer, { conversationId }: Target) =>
  [...files.keys()].flatMap((path) => {
    const name = new RegExp(`^threads/${conversationId}/inputs/[^/]+/(.*)$`, "u").exec(path)?.[1];
    return name === undefined ? [] : [name];
  });

const write = ({ conversationId: threadId }: Target) => {
  const text = steps([run("echo more")]);
  return { name: "message_thread", input: { threadId, text, wake: true, files: ["~/may.csv"] } };
};
/** What a task brought back. */
const untilBack = (target: Target) =>
  vi.waitFor(
    async () => {
      const { events, run: now } = await read(mira, target);
      const back = events.flatMap((it) => (it.kind === "results" ? it.done : []));
      expect([now.status, back.length]).toEqual(["complete", 1]);
      return back.flatMap(({ files }) => files);
    },
    { timeout: 45_000, interval: 50 },
  );
const firstTask = async (target: Target) => ({
  workspaceId: target.workspaceId,
  conversationId: (await read(mira, target)).tasks[0]?.conversationId ?? "",
});

describe.concurrent("files for another agent", () => {
  it("go with the task and come back with its result, and no other thread has them", async () => {
    const { computer, workspaceId, ask, other } = await two();
    other.computer.files.set("sum.csv", Buffer.from("sum"));
    const task = {
      agentId: other.agentId,
      title: "Sum",
      task: steps([run("echo sum")], [attach("~/sum.csv")]),
      files: ["~/may.csv", "~/may.csv"],
    };
    const target = await ask([hand(task)]);
    const back = await untilBack(target);
    const below = await firstTask(target);
    const given = (await read(mira, below)).events[0];
    const sent = given?.kind === "task" ? given.files : [];
    expect(sent.map(({ name }) => name)).toEqual(["may.csv", "may 2.csv"]);
    expect(back.map(({ name }) => name)).toEqual(["sum.csv"]);
    expect(inputs(other.computer, below)).toEqual(["may.csv", "may 2.csv"]);
    expect(JSON.stringify(requestsAbout(below.conversationId).at(-1)?.body)).toContain(
      `inputs/${sent[0]?.id.slice(0, 8)}/may.csv (3 bytes)`,
    );

    await say(mira, target, steps([run("echo more")]));
    await until(() => expect(inputs(computer, target)).toEqual(["sum.csv"]));
    const third = await askNew(mira, workspaceId, steps([run("echo third")]), other.agentId);
    await untilRun(mira, third, "complete");
    expect(inputs(other.computer, third)).toEqual([]);

    await join(mira, workspaceId, ana);
    for (const { id: fileId } of [...sent, ...back]) {
      const place = { workspaceId, fileId };
      expect((await mira.call(api.files.download, place, null)).status).toBe(200);
      expect((await ana.call(api.files.download, place, null)).status).toBe(404);
    }
  });

  it("stop the whole call when one is missing, and the agent reads which", async () => {
    const { ask, other } = await two();
    const task = { agentId: other.agentId, title: "Sum", task: "Sum it up." };
    const tasks = [
      { ...task, files: ["~/may.csv"] },
      { ...task, files: ["~/june.csv"] },
    ];
    const target = await ask([{ name: "delegate", input: { tasks } }]);
    await expect(toldIn(target)).resolves.toEqual([
      "~/june.csv: No file june.csv. Nothing was sent.",
    ]);
    expect((await read(mira, target)).tasks).toEqual([]);
  });

  it("stand on the card, and what was there then is what goes", async () => {
    const { computer, workspaceId, ask, other, setRule } = await two();
    await setRule("delegate", "ask");
    const task = { agentId: other.agentId, title: "Sum", task: "Sum it up.", files: ["~/may.csv"] };
    const target = await ask([hand(task)]);
    const { requests } = await untilRun(mira, target, "complete");
    const requestId = requests[0]?.id ?? "";
    const place = { workspaceId, requestId };
    await expect(mira.ask(api.requests.readContent, place, null)).resolves.toMatchObject({
      fields: [{ value: "Sum it up.\n\nFiles from its computer:\n~/may.csv" }],
    });
    computer.files.set("may.csv", Buffer.from("changed"));
    await mira.ask(api.requests.decide, place, { decision: "allow", allowance: "once" });
    await until(async () => {
      const [file] = (await stored(workspaceId)).files;
      expect(file).toMatchObject({ name: "may.csv", size: 3 });
      expect(file?.conversationId).toBe((await read(mira, target)).tasks[0]?.conversationId);
    });
  });

  it("go with a message into the task too, and into no other thread", async () => {
    const { workspaceId, model, ask, other } = await two();
    const task = { agentId: other.agentId, title: "Sum", task: steps([run("echo sum")]) };
    const target = await ask([hand(task)]);
    await untilBack(target);
    const below = await firstTask(target);
    const desk = await addAgent(mira, workspaceId, model, [], "public");
    const others = { workspaceId, conversationId: randomUUID() };
    const hello = { agentId: desk, shared: true, question: "Hello", skills: [], files: [] };
    await mira.ask(api.conversations.ask, others, hello);
    await untilRun(mira, others, "complete");

    await say(mira, target, steps([write(below)], [write(others)]));
    await until(() => expect(inputs(other.computer, below)).toEqual(["may.csv"]));
    await until(async () =>
      expect((await toldIn(target)).at(-1)).toBe(
        "Files can only go to a task that you handed over in this thread. Nothing was sent.",
      ),
    );
    const { events } = await read(mira, below);
    const sent = events.flatMap((it) => (it.kind === "question" ? it.files : []));
    expect(sent).toMatchObject([{ name: "may.csv", size: 3 }]);
    expect(
      (await read(mira, others)).events.filter(({ kind }) => kind === "question"),
    ).toHaveLength(1);
  });
});

const script = { files: { "scripts/count.sh": "echo 3" } };
const load = (name: string) => [{ name: "load_skill", input: { name } }];
const folder = (
  { conversationId }: Target,
  { skillId }: { skillId: string },
  name: string,
  version = 1,
) => `threads/${conversationId}/skills/${skillId.slice(0, 8)}-${version}/${name}`;
const order = ({ asked }: ControlServer) =>
  asked.filter((line) => line.startsWith("PUT ")).map((line) => line.split("/")[1]?.split("?")[0]);

describe.concurrent("a skill with files", () => {
  it("comes with the next command after the thread loaded it, once for each home folder", async () => {
    const { computer, workspaceId, ask } = await office();
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name, script);
    const plain = await addSkill(mira, workspaceId, unique());
    const { name: other } = (await mira.ask(api.skills.read, plain, null)).newest;
    const target = await ask(
      [run("echo before")],
      [...load(name), ...load(other)],
      [run("echo one")],
      [run("echo two")],
    );
    const told = (await toldIn(target)).join("\n");
    expect(told).toContain(folder(target, skill, name).split("/").slice(2).join("/"));
    expect(order(computer)).toEqual(["runs", "folders", "runs", "runs"]);
    expect([...computer.folders.keys()]).toEqual([folder(target, skill, name)]);
    const zip = readZip(computer.folders.get(folder(target, skill, name)) ?? Buffer.alloc(0));
    expect(zip.entries.map(({ path }) => path).toSorted()).toEqual([
      "SKILL.md",
      "scripts/count.sh",
    ]);

    // A later run still has the text, and loading it again brings no second copy.
    await say(mira, target, steps(load(name), [run("echo three")]));
    await untilStarted(computer, "echo three");
    expect(order(computer)).toEqual(["runs", "folders", "runs", "runs", "runs"]);

    await untilRun(mira, target, "complete");
    await unrestricted((tx) =>
      tx.computer.updateMany({ where: { workspaceId }, data: { homeCreatedAt: new Date() } }),
    );
    await say(mira, target, steps([run("echo four")]));
    await untilStarted(computer, "echo four");
    expect(order(computer).slice(5)).toEqual(["folders", "runs"]);
  });

  it("comes when a person starts it with /, and one that is switched on only once it is loaded", async () => {
    const { computer, workspaceId, agentId } = await office();
    const [started, listed] = [unique(), unique()];
    const on = await addSkill(mira, workspaceId, listed, script);
    await mira.ask(api.skills.setForAll, on, { forAll: true });
    const { skillId } = await addSkill(mira, workspaceId, started, script);
    const question = steps([run("echo started")]);
    const target = await askNew(mira, workspaceId, question, agentId, [skillId]);
    await untilRun(mira, target, "complete");
    expect([...computer.folders.keys()]).toEqual([folder(target, { skillId }, started)]);
    await say(mira, target, steps(load(listed), [run("echo then")]));
    await untilStarted(computer, "echo then");
    expect([...computer.folders.keys()][1]).toBe(folder(target, on, listed));
  });

  it("gets a folder of its own for a newer version", async () => {
    const { computer, workspaceId, ask } = await office();
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name, script);
    const target = await ask(load(name), [run("echo one")]);
    await untilRun(mira, target, "complete");
    await edit(mira, skill, "Count twice");
    await say(mira, target, steps(load(name), [run("echo two")]));
    await untilStarted(computer, "echo two");
    expect([...computer.folders.keys()]).toEqual([
      folder(target, skill, name),
      folder(target, skill, name, 2),
    ]);
  });
});

describe.concurrent("a file that an agent attaches", () => {
  it("stands below its answer, and everyone in the thread can download it", async () => {
    const { computer, workspaceId, ask } = await office();
    computer.files.set("report.csv", Buffer.from("a,b"));
    const paths = ["~/report.csv", "~/report.csv", "nothing.csv"];
    const target = await ask(paths.map(attach));
    const [first, second, ...rest] = await changesOf(target);
    expect(rest).toEqual([{ kind: "file_failed", path: "nothing.csv" }]);
    if (first?.kind !== "file" || second?.kind !== "file") {
      throw new Error("There is no file");
    }
    expect([first.file.name, second.file.name]).toEqual(["report.csv", "report 2.csv"]);
    const place = { workspaceId, fileId: first.file.id };
    const answer = await outcome(mira.call(api.files.download, place, null));
    expect(answer).toEqual([200, "a,b"]);
    await expect(toldIn(target)).resolves.toEqual([
      "Attached as report.csv. People see it below your answer.",
      "Attached as report 2.csv. People see it below your answer.",
      `No file threads/${target.conversationId}/nothing.csv.`,
    ]);
  });

  it("is only for people who see the thread, also when a task attached it", async () => {
    const { computer, workspaceId, model } = await office();
    await join(mira, workspaceId, ana);
    const [agentId, roleId] = [randomUUID(), randomUUID()];
    const setPeople = (...people: Array<Person>) =>
      mira.ask(
        api.people.saveReadRole,
        { workspaceId, roleId },
        { name: "Finance", unrestricted: false, memberIds: people.map(({ id }) => id) },
      );
    await setPeople(mira, ana);
    await mira.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name: "Finance desk",
        face: "🧾",
        instructions: "Help.",
        skillIds: [],
        model,
        access: { kind: "public", reads: [roleId], edits: [] },
      },
    );
    await giveComputer({ workspaceId, agentId, userId: null }, computer.port);
    computer.files.set("report.csv", Buffer.from("a,b"));
    const task = { title: "Report", task: steps([attach("~/report.csv")]) };
    const question = steps([hand(task)]);
    const onlyMe = await askNew(ana, workspaceId, question, agentId);
    const shared = { workspaceId, conversationId: randomUUID() };
    await ana.ask(api.conversations.ask, shared, {
      agentId,
      shared: true,
      question,
      skills: [],
      files: [],
    });
    const fileOf = async (target: Target) => {
      await until(async () => {
        expect((await read(ana, target)).tasks).toMatchObject([{ state: "complete" }]);
      });
      const [task] = (await read(ana, target)).tasks;
      const below = { workspaceId, conversationId: task?.conversationId ?? "" };
      const [change] = changes(await read(ana, below));
      if (change?.kind !== "file") {
        throw new Error("There is no file");
      }
      return change.file.id;
    };
    const files = [await fileOf(onlyMe), await fileOf(shared)];
    const statuses = (who: Person) =>
      Promise.all(
        files.map(
          async (fileId) =>
            (await who.call(api.files.download, { workspaceId, fileId }, null)).status,
        ),
      );
    await expect(statuses(ana)).resolves.toEqual([200, 200]);
    await expect(statuses(mira)).resolves.toEqual([404, 200]);
    await setPeople(mira);
    await expect(statuses(ana)).resolves.toEqual([404, 404]);
    await expect(statuses(mira)).resolves.toEqual([404, 200]);
  });
});

describe.concurrent("a computer that is off", () => {
  it("is what the model and the people read, and nothing ran", async () => {
    const { computer, ask } = await office();
    computer.close();
    const target = await ask([run("echo nowhere")]);
    await expect(changesOf(target)).resolves.toMatchObject([
      { outcome: { kind: "not_run", problem: "docker_away" } },
    ]);
    await expect(toldIn(target)).resolves.toEqual([
      expect.stringMatching(/^Your computer is off.+The command did not run\.$/u),
    ]);
  });
});

describe.concurrent("the browser in a run", () => {
  const open = { name: "browser_open", input: { url: "https://shop.example/order" } };
  const click = { name: "browser_act", input: { action: "click", ref: "abc_e1" } };
  const page = { name: "browser_read", input: { after: 345 } };
  it("uses the thread's tab, gives the model the text and asks before a click", async () => {
    const { computer, ask, setRule, workspaceId } = await office();
    await setRule("browser_act", "ask");
    const target = await ask([open], [page], [click]);
    expect((await toldIn(target))[0]).toContain("Send order");
    const { requests } = await read(mira, target);
    expect(requests).toMatchObject([
      { title: "On shop.example: click “Send order”", state: "open" },
    ]);
    expect(computer.pages).toEqual([
      { action: "open", ...open.input },
      { action: "read", after: 345 },
    ]);
    await mira.ask(
      api.requests.decide,
      { workspaceId, requestId: requests[0]?.id ?? "" },
      { decision: "allow", allowance: "once" },
    );
    await until(() =>
      expect(computer.pages.at(-1)).toEqual({
        ...click.input,
        expect: '- button "Send order" [active] [ref=abc_e1]',
      }),
    );
    expect(computer.asked.filter((line) => line.endsWith("/page"))).toEqual(
      Array(3).fill("POST /threads/" + target.conversationId + "/page"),
    );
  });
  it("retries a lost read, never a lost action, and leaves a switched-off tool out", async () => {
    const { computer, ask, setRule } = await office();
    computer.loseNextPage();
    const sent = await ask([open]);
    expect((await toldIn(sent))[0]).toContain("no answer came back");
    computer.loseNextPage();
    const seen = await ask([page]);
    expect((await toldIn(seen))[0]).toContain("Send order");
    await setRule("browser_act", "off");
    await untilRun(mira, await ask([click]), "complete");
    expect(computer.pages).toEqual([
      { action: "open", ...open.input },
      { action: "read", after: 345 },
      { action: "read", after: 345 },
    ]);
  });
});

it("sends both pictures from one step in order and leaves them out of a new home", async () => {
  const { workspaceId, ask, computer } = await office();
  const thread = await ask([
    { name: "browser_look", input: {} },
    { name: "screen_look", input: { area: null } },
  ]);
  await untilRun(mira, thread, "complete");
  const page = Buffer.from("picture-picture").toString("base64");
  const desktop = Buffer.from("picture-screen").toString("base64");
  const body = JSON.stringify(requestsAbout(desktop).at(-1)?.body);
  expect(body).toContain(page);
  expect(body.indexOf(page)).toBeLessThan(body.indexOf(desktop));
  expect(body).toContain("kept in this thread");
  await unrestricted((tx) =>
    tx.computer.updateMany({ where: { workspaceId }, data: { homeCreatedAt: new Date() } }),
  );
  await say(mira, thread, steps([run("echo new home")]));
  await untilRun(mira, thread, "complete");
  expect(computer.started).toContain("echo new home");
  expect(computer.files.size).toBe(0);
});

it("summarizes older steps before dropping a picture to fit the context", async () => {
  const { workspaceId, agentId } = await office();
  const marker = "Summarize for a picture " + randomUUID();
  const question =
    marker +
    "\n" +
    steps(
      [run("echo first")],
      [run("echo second")],
      [run("echo third")],
      [{ name: "browser_look", input: {} }],
    );
  const thread = await askNew(mira, workspaceId, question, agentId);
  await untilRun(mira, thread, "complete");
  const sent = JSON.stringify(requestsAbout(marker).at(-1)?.body);
  expect(sent).toContain("Summary so far.");
  expect(sent).toContain(Buffer.from("picture-picture").toString("base64"));
});

it("releases the mouse at the end of the run and leaves commands running", async () => {
  const { computer, ask } = await office();
  const thread = await ask(
    [run("sleep 30", 0)],
    [{ name: "screen_act", input: { action: "press", keys: "Return" } }],
  );
  const {
    run: { id },
  } = await untilRun(mira, thread, "complete");
  await until(() => expect(computer.asked).toContain("DELETE /runs/" + id + "/mouse"));
  expect(computer.stateOf("sleep 30")).toBe("running");
});

it("sends a picture only to the next model step and saves bytes only in thread files", async () => {
  const { workspaceId, ask, computer } = await office();
  const target = await ask(
    [{ name: "browser_look", input: {} }],
    [{ name: "screen_look", input: { area: null } }],
    [{ name: "screen_act", input: { action: "press", keys: "Return" } }],
    [run("echo done with pictures")],
  );
  const changes = await changesOf(target);
  expect(changes.map((it) => it.kind)).toEqual(["picture", "picture", "picture", "command"]);
  const { log, files } = await stored(workspaceId);
  expect(files).toHaveLength(3);
  const bytes = Buffer.from("picture-picture").toString("base64");
  expect(JSON.stringify(log)).not.toContain(bytes);
  const messages = requestsAbout("echo done with pictures").map(({ body }) => JSON.stringify(body));
  expect(messages.filter((it) => it.includes(bytes))).toHaveLength(1);
  expect(messages.at(-1)).not.toContain("image_url");
  expect(
    computer.asked.filter((it) => it.includes("/screen?thread=" + target.conversationId)),
  ).toHaveLength(2);
});

it("a text model has the browser but no picture or desktop actions", async () => {
  const computer = await controlServer();
  const { workspaceId, agentId } = await agentWithComputer(mira, computer, "follows-thinking");
  const question = "Show tools. " + randomUUID();
  await untilRun(mira, await askNew(mira, workspaceId, question, agentId), "complete");
  const request = requestsAbout(question).at(-1)?.body;
  const offered = z
    .object({ tools: z.array(z.object({ function: z.object({ name: z.string() }) })) })
    .parse(request)
    .tools.map(({ function: fn }) => fn.name);
  expect(offered).toContain("browser_read");
  for (const name of ["browser_look", "screen_look", "screen_act"]) {
    expect(offered).not.toContain(name);
  }
});

describe("a person takes over", () => {
  const signIn = {
    name: "ask_to_take_over",
    input: { reason: "Please sign in on the order page." },
  };
  it("waits for a real hand-back and continues only once, even from a second thread", async () => {
    const { workspaceId, ask } = await office();
    const thread = await ask([signIn]);
    const {
      requests: [card],
    } = await untilRun(mira, thread, "complete");
    expect(card).toMatchObject({ kind: "takeover", state: "open", title: signIn.input.reason });
    for (const input of [
      { decision: "allow", allowance: "once" },
      { decision: "answer", answers: ["Done"] },
    ] as const) {
      const response = await mira.call(
        api.requests.decide,
        { workspaceId, requestId: card?.id ?? "" },
        input.decision === "answer" ? { decision: "answer", answers: [...input.answers] } : input,
      );
      expect(response.status).toBe(400);
    }
    await mira.ask(api.desktops.handBack, thread, null);
    expect((await read(mira, thread)).requests[0]?.state).toBe("open");
    await mira.ask(api.desktops.takeOver, thread, null);
    const also = await ask([signIn]);
    await untilRun(mira, also, "complete");
    await Promise.all(
      [also, thread].map((target) => mira.ask(api.desktops.handBack, target, null)),
    );
    const done = await untilRun(mira, thread, "complete");
    expect(done.requests).toMatchObject([{ state: "answered", by: { name: "Mira" }, answers: [] }]);
    expect(done.events.filter((event) => event.kind === "decided")).toHaveLength(1);
    expect(done.earlier).toHaveLength(1);
    expect((await read(mira, also)).requests[0]?.state).toBe("open");
  });
  it("answers requests made during control once and hands back before refreshing status", async () => {
    const { computer, ask } = await office();
    const thread = await ask();
    await untilRun(mira, thread, "complete");
    await mira.ask(api.desktops.takeOver, thread, null);
    await say(
      mira,
      thread,
      steps([signIn, { ...signIn, input: { reason: "Please enter the code." } }]),
    );
    expect((await untilRun(mira, thread, "complete")).requests).toHaveLength(2);
    const start = computer.asked.length;
    await mira.ask(api.desktops.handBack, thread, null);
    expect(computer.asked[start]).toBe("DELETE /driver?person=" + mira.id);
    expect(computer.driver()).toBeNull();
    const done = await untilRun(mira, thread, "complete");
    expect(done.requests.map(({ state }) => state)).toEqual(["answered", "answered"]);
    expect(done.events.filter(({ kind }) => kind === "decided")).toHaveLength(2);
    expect(done.earlier).toHaveLength(2);
  });

  it("answers a task that needs the same computer when the person hands back in the parent", async () => {
    const { ask } = await office();
    const parent = await ask([
      { name: "delegate", input: { tasks: [{ title: "Order", task: steps([signIn]) }] } },
    ]);
    await until(async () =>
      expect((await read(mira, parent)).tasks).toMatchObject([
        { state: "waiting", reason: "request" },
      ]),
    );
    await mira.ask(api.desktops.takeOver, parent, null);
    await mira.ask(api.desktops.handBack, parent, null);
    expect((await read(mira, parent)).requests).toMatchObject([{ state: "answered" }]);
    await until(async () =>
      expect((await read(mira, parent)).tasks).toMatchObject([{ state: "complete", open: false }]),
    );
  });

  it("watches for a request even when someone takes over before a task asks", async () => {
    const { computer, ask, workspaceId } = await office();
    const parent = await ask([
      { name: "delegate", input: { tasks: [{ title: "Order", task: steps([signIn]) }] } },
    ]);
    const task = await vi.waitFor(async () => {
      const current = await read(mira, parent);
      expect(current.tasks).toMatchObject([{ state: "waiting", reason: "request" }]);
      const [card] = current.requests;
      if (!card) {
        throw new Error("Missing task request");
      }
      return { workspaceId, conversationId: card.conversationId };
    }, 15_000);
    expect(task.conversationId).not.toBe(parent.conversationId);
    computer.idleAfter(4000);
    await mira.ask(api.desktops.takeOver, task, null);
    await say(mira, task, steps([signIn]));
    await untilRun(mira, task, "complete");
    await until(async () =>
      expect((await read(mira, parent)).tasks).toMatchObject([{ state: "complete", open: false }]),
    );
    expect((await read(mira, task)).requests.map(({ state }) => state)).toEqual([
      "closed",
      "answered",
    ]);
  });

  it("runs again after idle expiry with no browser left to tell it", async () => {
    const { computer, ask } = await office();
    const thread = await ask([signIn]);
    await untilRun(mira, thread, "complete");
    computer.idleAfter(700);
    expect(await mira.ask(api.desktops.takeOver, thread, null)).toMatchObject({
      driver: { isYou: true },
    });
    expect((await read(mira, thread)).requests[0]?.state).toBe("open");
    await until(async () => expect((await read(mira, thread)).requests[0]?.state).toBe("answered"));
    expect((await untilRun(mira, thread, "complete")).earlier).toHaveLength(1);
  });
});

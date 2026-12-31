import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { Conversation } from "@company/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { createRuntime } from "../src/app/create-runtime.ts";
import { computerOptions, removeLeftovers } from "../src/modules/computers/host.service.ts";
import { dockerClient } from "../src/platform/docker.ts";
import { run, steps } from "./control-server.ts";
import {
  askNew,
  env,
  found,
  jobsOf,
  modelServer,
  options,
  person,
  pickModel,
  read,
  requestsAbout,
  stop,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { MODEL_KEY } from "./model-server.ts";

// Whole answers of agents, with a worker and real computers. A scripted model calls the tools.

const docker = dockerClient(env.DOCKER_SOCKET ?? "");
const computers = {
  ...computerOptions({ image: env.COMPUTER_IMAGE ?? "", awake: 2 }),
  // Nobody sends one of these to sleep for another within a test.
  rest: 600,
};
let mira: Person;

beforeAll(async () => {
  mira = await person("Mira");
  await work({ computers }, docker);
});

/** Removes the computers that are there, because only two may be awake. */
async function clear() {
  await unrestricted((tx) => tx.computer.deleteMany());
  const { database, modelFetch } = createRuntime(options);
  await removeLeftovers({ database, docker });
  await Promise.all([database.close(), modelFetch.close()]);
}
afterAll(clear);

async function agent(key: string | null = null) {
  const workspaceId = await found(mira);
  const model = await pickModel(mira, workspaceId, "follows", { key });
  const add = async (name: string) => {
    const agentId = randomUUID();
    await mira.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name,
        face: "🧮",
        instructions: "Prepare payroll.",
        model,
        skillIds: [],
        access: { kind: "private" },
      },
    );
    const ask = (calls: Parameters<typeof steps>, files: Array<string> = []) =>
      askNew(mira, workspaceId, steps(...calls), agentId, [], files);
    return { agentId, ask };
  };
  return { workspaceId, add, ...(await add("Payroll")) };
}

const changes = ({ events }: Conversation) =>
  events.flatMap((event) =>
    event.kind !== "learned" && "change" in event && event.change ? [event.change] : [],
  );
const untilRunning = (target: Target, output: string) =>
  vi.waitFor(
    async () => {
      const { run: now } = await read(mira, target);
      expect(now.draft?.command?.output).toContain(output);
    },
    { timeout: 50_000, interval: 100 },
  );

const loop = (name: string) => run(`echo ${name}; while sleep 0.2; do :; done`);

describe("an agent with a computer", () => {
  it("works with a file that a person sent and attaches another one", async () => {
    const { workspaceId, ask } = await agent();
    const sent = await mira.upload(workspaceId, "sales.csv", Buffer.from("a,1\nb,2\n"));
    const target = await ask(
      [
        [
          run(
            String.raw`wc -l < inputs/*/sales.csv > lines.txt && cat lines.txt; printf '\e[31mred\e[0m'`,
          ),
        ],
        [run("cp lines.txt ~/copy.txt && pwd")],
        ["lines.txt", "~/copy.txt", "inputs", "~"].map((path) => ({
          name: "attach_file",
          input: { path },
        })),
      ],
      [sent.id],
    );
    const thread = await untilRun(mira, target, "complete");
    const seen = changes(thread);
    const ended = { kind: "command", outcome: { kind: "ended", exitCode: 0 } };
    expect(seen).toMatchObject([
      ended,
      ended,
      { kind: "file", file: { name: "lines.txt" } },
      { kind: "file", file: { name: "copy.txt" } },
      { kind: "file_failed", path: "inputs" },
      { kind: "file_failed", path: "~" },
    ]);
    const told = JSON.stringify(requestsAbout(target.conversationId).at(-1)?.body);
    expect(told.split("This is a folder.")).toHaveLength(3);
    const position = String(thread.events.find(({ kind }) => kind === "result")?.position);
    const { results } = await mira.ask(
      api.conversations.readStepResults,
      { ...target, position },
      null,
    );
    expect(results).toEqual(["2\nred"]);
    const file = seen[2];
    if (file?.kind !== "file") {
      throw new Error("There is no file");
    }
    const place = { workspaceId, fileId: file.file.id };
    const answer = await mira.call(api.files.download, place, null);
    expect((await answer.text()).trim()).toBe("2");
  });

  it("stops in one thread and goes on in another", { timeout: 90_000 }, async () => {
    const { ask } = await agent();
    const [one, other] = [await ask([[loop("one")]]), await ask([[loop("other")]])];
    await untilRunning(one, "one");
    await untilRunning(other, "other");
    await stop(mira, one);
    expect(changes(await read(mira, one))).toMatchObject([
      { outcome: { kind: "stopped", because: "asked" } },
    ]);
    expect((await read(mira, other)).run.status).toBe("running");
    await stop(mira, other);
  });

  it("waits for its computer while too many are awake, and people read that", async () => {
    // The computers of the two agents above are awake.
    const { workspaceId, ask } = await agent();
    const waiting = (target: Target) =>
      vi.waitFor(
        async () => {
          const { run: now } = await read(mira, target);
          expect(now.draft?.command).toMatchObject({ command: "echo here", isWaiting: true });
        },
        { timeout: 30_000, interval: 100 },
      );
    const given = await ask([[run("echo here")]]);
    await waiting(given);
    await stop(mira, given);
    // Its worker has let go of it long before it would give up.
    await vi.waitFor(
      async () => expect((await jobsOf(given)).map(({ state }) => state)).toEqual(["completed"]),
      { timeout: 10_000, interval: 100 },
    );
    expect((await stored(workspaceId)).log.map(({ kind }) => kind)).not.toContain("sent");

    const target = await ask([[run("echo here")]]);
    await waiting(target);
    const awake = await unrestricted((tx) =>
      tx.computer.findMany({ where: { port: { not: null } }, orderBy: { id: "asc" } }),
    );
    expect(awake).toHaveLength(2);
    execFileSync("docker", ["stop", "runhall-" + awake[0]?.id]);
    expect(changes(await untilRun(mira, target, "complete"))).toMatchObject([
      { outcome: { kind: "ended", exitCode: 0 } },
    ]);
  });
});

/** What the last command of a thread wrote. */
async function lastOutput(target: Target) {
  const { events } = await untilRun(mira, target, "complete");
  const position = String(events.findLast(({ kind }) => kind === "result")?.position);
  const { results } = await mira.ask(
    api.conversations.readStepResults,
    { ...target, position },
    null,
  );
  return results.join("");
}

describe("the computer of an agent", () => {
  beforeAll(clear);

  it("never has the keys of the model and the connection that its run used", async () => {
    const accountKey = "mail-key-5e1f0c2a";
    const { workspaceId, agentId, ask } = await agent(MODEL_KEY);
    const server = { workspaceId, serverId: randomUUID() };
    const { mail } = modelServer;
    mail.reset();
    await mira.ask(api.toolServers.add, server, {
      name: "Mail",
      address: modelServer.origin + "/mail",
      agentId: null,
      headers: {},
    });
    await mira.ask(api.toolServers.connect, server, {
      owner: { kind: "me" },
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      revision: null,
      label: "My mail",
      requestId: randomUUID(),
      method: { kind: "key", key: accountKey },
    });
    const place = { workspaceId, agentId };
    const [connected] = await mira.ask(api.toolServers.listOfAgent, place, null);
    const tools = (connected?.accounts[0]?.tools ?? []).map((tool) => ({
      ...tool,
      serverId: server.serverId,
    }));
    await mira.ask(api.toolServers.setToolsOfAgent, place, { base: 1, tools });
    const read = (await mira.ask(api.agentTools.list, place, null)).find(
      ({ title }) => title === "Mail · read",
    );
    // No pattern matches itself, and the note proves that the search finds what is there.
    const patterns = [MODEL_KEY, accountKey, "note-7c1"].map((it) => `[${it[0]}]${it.slice(1)}`);
    const target = await ask([
      [{ name: read?.tool ?? "", input: { subject: "Hello" } }],
      [run("printf 'note-%s' 7c1 > /tmp/note")],
      [
        run(
          `sudo grep -rlsaE -D skip '${patterns.join("|")}' /home /root /etc /opt /run /tmp /var /proc/[0-9]*/environ /proc/[0-9]*/cmdline; true`,
        ),
      ],
    ]);
    await expect(lastOutput(target)).resolves.toBe("/tmp/note\n");
    expect(mail.calls).toEqual([{ name: "read", account: accountKey }]);
    const { authorization } = requestsAbout(target.conversationId).at(-1) ?? {};
    expect(authorization).toBe("Bearer " + MODEL_KEY);
  });

  it("gets the files sent to a task, and the computer of the agent that handed it over does not", async () => {
    await clear();
    const { workspaceId, add, ask } = await agent();
    const other = await add("Research");
    const look = [run("echo here; find ~ -name sales.csv | xargs --no-run-if-empty basename")];
    const task = { agentId: other.agentId, title: "Sales", task: steps(look) };
    const target = await ask([[{ name: "delegate", input: { tasks: [task] } }]]);
    const { tasks } = await vi.waitFor(
      async () => {
        const thread = await read(mira, target);
        expect(thread.tasks).toMatchObject([{ state: "complete" }]);
        return thread;
      },
      { timeout: 30_000, interval: 100 },
    );
    const below = { workspaceId, conversationId: tasks[0]?.conversationId ?? "" };
    const file = await mira.upload(workspaceId, "sales.csv", Buffer.from("a,1\n"));
    const text = steps(look);
    await mira.ask(api.conversations.say, below, {
      id: randomUUID(),
      text,
      skills: [],
      files: [file.id],
    });
    await vi.waitFor(async () => expect(await lastOutput(below)).toBe("here\nsales.csv\n"), {
      timeout: 30_000,
      interval: 100,
    });
    await untilRun(mira, target, "complete");
    await expect(lastOutput(await ask([look]))).resolves.toBe("here\n");
  });

  it("runs the script of a skill it loaded, and keeps what it changed in its copy", async () => {
    await clear();
    const { workspaceId, ask } = await agent();
    const name = "count-lines";
    await mira.ask(
      api.skills.create,
      { workspaceId, skillId: randomUUID() },
      {
        name,
        description: "Counts lines",
        body: "Run scripts/count.sh.",
        audience: { kind: "team" },
        files: [
          {
            path: "scripts/count.sh",
            content: Buffer.from("#!/bin/sh\necho 3 lines\n").toString("base64"),
            isExecutable: true,
          },
        ],
      },
    );
    const load = { name: "load_skill", input: { name } };
    const script = `skills/*/${name}/scripts/count.sh`;
    const target = await ask([[load], [run(script)], [run(`sed -i s/3/4/ ${script}`)]]);
    const outputs = async () => {
      const { events } = await untilRun(mira, target, "complete");
      const results = events.filter(
        (event) => event.kind === "result" && event.change?.kind === "command",
      );
      return Promise.all(
        results.map(async ({ position }) => {
          const place = { ...target, position: String(position) };
          return (
            await mira.ask(api.conversations.readStepResults, place, null)
          ).results[0]?.trim();
        }),
      );
    };
    expect((await outputs())[0]).toBe("3 lines");
    const again = steps([load], [run(script)]);
    await mira.ask(api.conversations.say, target, {
      id: randomUUID(),
      text: again,
      skills: [],
      files: [],
    });
    await vi.waitFor(async () => expect((await outputs())[2]).toBe("4 lines"), {
      timeout: 30_000,
      interval: 200,
    });
  });

  it("gets files with a task, and the agent that handed it over gets files back", async () => {
    await clear();
    const { add, ask, workspaceId } = await agent();
    const other = await add("Research");
    const task = {
      agentId: other.agentId,
      title: "Count",
      task: steps(
        [run("wc -l < inputs/*/sales.csv > lines.txt")],
        [{ name: "attach_file", input: { path: "lines.txt" } }],
      ),
      files: ["sales.csv"],
    };
    const target = await ask([
      [run(String.raw`printf 'a,1\nb,2\n' > sales.csv`)],
      [{ name: "delegate", input: { tasks: [task] } }],
    ]);
    await vi.waitFor(
      async () => {
        const { events, run: now } = await read(mira, target);
        expect(now.status).toBe("complete");
        expect(events.find(({ kind }) => kind === "results")).toMatchObject({
          done: [{ state: "complete", files: [{ name: "lines.txt" }] }],
        });
      },
      { timeout: 30_000, interval: 100 },
    );
    const look = steps([run("cat inputs/*/lines.txt")]);
    await mira.ask(api.conversations.say, target, {
      id: randomUUID(),
      text: look,
      skills: [],
      files: [],
    });
    await vi.waitFor(async () => expect((await lastOutput(target)).trim()).toBe("2"), {
      timeout: 30_000,
      interval: 100,
    });
    const third = await askNew(
      mira,
      workspaceId,
      steps([run("ls ~/threads/*/inputs")]),
      other.agentId,
    );
    expect((await lastOutput(third)).trim().split("\n")).toHaveLength(1);
    await expect(
      lastOutput(await askNew(mira, workspaceId, steps([run("ls -A")]), other.agentId)),
    ).resolves.toBe("Exit code 0. It wrote no output.");
  });
});

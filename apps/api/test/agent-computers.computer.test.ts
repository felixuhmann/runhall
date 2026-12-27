import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { Conversation } from "@company/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { dockerClient } from "../src/infra/docker.ts";
import { computerOptions, removeLeftovers } from "../src/services/computer-host.ts";
import { createRuntime } from "../src/services/runtime.ts";
import { run, steps } from "./control-server.ts";
import {
  askNew,
  env,
  found,
  jobsOf,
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

afterAll(async () => {
  await unrestricted((tx) => tx.computer.deleteMany());
  const { database, modelFetch } = createRuntime(options);
  await removeLeftovers({ database, docker });
  await Promise.all([database.close(), modelFetch.close()]);
});

async function agent() {
  const workspaceId = await found(mira);
  const model = await pickModel(mira, workspaceId, "follows");
  const agentId = randomUUID();
  await mira.ask(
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
  const ask = (calls: Parameters<typeof steps>, files: Array<string> = []) =>
    askNew(mira, workspaceId, steps(...calls), agentId, [], files);
  return { workspaceId, ask };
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
    const { results } = await mira.ask(endpoints.stepResults, { ...target, position }, null);
    expect(results).toEqual(["2\nred"]);
    const file = seen[2];
    if (file?.kind !== "file") {
      throw new Error("There is no file");
    }
    const place = { workspaceId, fileId: file.file.id };
    const answer = await mira.call(endpoints.downloadFile, place, null);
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

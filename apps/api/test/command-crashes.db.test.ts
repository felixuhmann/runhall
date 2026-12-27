import type { Conversation } from "@company/shared";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import { agentWithComputer, controlServer, run, steps } from "./control-server.ts";
import {
  askNew,
  db,
  person,
  read,
  stop,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

let mira: Person;
beforeAll(async () => {
  mira = await person("Mira");
  await noticeLostWorkersAfter(3);
});

async function office() {
  const computer = await controlServer();
  const first = await startWorkerProcess();
  const { workspaceId, agentId } = await agentWithComputer(mira, computer);
  const ask = (...calls: Parameters<typeof steps>) =>
    askNew(mira, workspaceId, steps(...calls), agentId);
  const kinds = async () =>
    (await stored(workspaceId)).log
      .map(({ kind }) => kind)
      .filter((kind) => kind === "sent" || kind === "result");
  return { computer, first, workspaceId, ask, kinds };
}

const changes = ({ events }: Conversation) =>
  events.flatMap((event) => (event.kind === "result" && event.change ? [event.change] : []));

it.each([
  ["before the computer has the command", "PUT /runs", "before"],
  ["after it started, before anyone says so", "PUT /runs", "after"],
  ["while it waits for the end", "GET /runs", "after"],
] as const)(
  "a worker that dies %s has it run once",
  { timeout: 90_000 },
  async (_, request, at) => {
    const { computer, first, ask, kinds } = await office();
    const held = computer.hold(request, at);
    const target = await ask([run("make")]);
    await held;
    await first.end("SIGKILL");
    await expect(kinds()).resolves.toEqual(["sent"]);
    // Both look for what the first one left.
    await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    await vi.waitFor(() => expect(computer.started).toEqual(["make"]), 60_000);
    computer.write("make", "done\n");
    computer.end("make");
    expect(changes(await untilRun(mira, target, "complete"))).toEqual([
      { kind: "command", id: "2-1", command: "make", outcome: { kind: "ended", exitCode: 0 } },
    ]);
    expect(computer.started).toEqual(["make"]);
    await expect(kinds()).resolves.toEqual(["sent", "result"]);
  },
);

/** Makes the worker wait right before it saves the result of a call, and ends it there. */
async function dieBeforeResult(
  { first, workspaceId }: Pick<Awaited<ReturnType<typeof office>>, "first" | "workspaceId">,
  ask: () => Promise<Target>,
): Promise<Target> {
  await unrestricted(async (tx) => {
    await tx.$executeRaw`CREATE FUNCTION before_result() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(4900); RETURN NEW; END $$`;
    await tx.$executeRaw`CREATE TRIGGER before_result BEFORE INSERT ON event FOR EACH ROW
      WHEN (NEW.kind = 'result') EXECUTE FUNCTION before_result()`;
  });
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(4900)`;
        const asked = await ask();
        await vi.waitFor(() => untilBlocked(tx), 30_000);
        expect((await stored(workspaceId)).files).toHaveLength(1);
        await first.end("SIGKILL");
        return asked;
      },
      { timeout: 40_000 },
    );
  } finally {
    await unrestricted(async (tx) => {
      await tx.$executeRaw`DROP TRIGGER before_result ON event`;
      await tx.$executeRaw`DROP FUNCTION before_result()`;
    });
  }
}

it("a worker that dies after it attached a file leaves one file", { timeout: 90_000 }, async () => {
  const its = await office();
  const { computer, workspaceId, ask, kinds } = its;
  computer.files.set("report.csv", Buffer.from("a,b"));
  const target = await dieBeforeResult(its, () =>
    ask([{ name: "attach_file", input: { path: "~/report.csv" } }]),
  );
  await vi.waitFor(() => expect(kinds()).resolves.toEqual(["sent"]));
  await startWorkerProcess();
  expect(changes(await untilRun(mira, target, "complete"))).toMatchObject([
    { kind: "file", file: { name: "report.csv" } },
  ]);
  expect((await stored(workspaceId)).files).toHaveLength(1);
  await expect(kinds()).resolves.toEqual(["sent", "result"]);
});

it(
  "a worker that dies while it hands over a file leaves one task with one file",
  { timeout: 90_000 },
  async () => {
    const its = await office();
    const { computer, workspaceId, ask } = its;
    computer.files.set("report.csv", Buffer.from("a,b"));
    const task = { title: "Sum", task: "Sum it up.", files: ["~/report.csv"] };
    const target = await dieBeforeResult(its, () =>
      ask([{ name: "delegate", input: { tasks: [task] } }]),
    );
    expect((await stored(workspaceId)).tasks).toEqual([]);
    // The next worker does not need the computer for it again.
    computer.files.delete("report.csv");
    await startWorkerProcess();
    await vi.waitFor(
      async () => {
        const { tasks, run: now } = await read(mira, target);
        expect(tasks).toMatchObject([{ state: "complete" }]);
        expect(now.status).toBe("complete");
      },
      { timeout: 60_000, interval: 100 },
    );
    const { tasks, files, log } = await stored(workspaceId);
    expect(files).toMatchObject([{ name: "report.csv", conversationId: tasks[0]?.conversationId }]);
    expect(log.filter(({ kind }) => kind === "task")).toHaveLength(1);
  },
);

it("Stop ends a command whose worker is gone", { timeout: 90_000 }, async () => {
  const { computer, first, ask } = await office();
  const target = await ask([run("make")]);
  await vi.waitFor(() => expect(computer.started).toEqual(["make"]), 30_000);
  await first.end("SIGKILL");
  await stop(mira, target);
  expect(computer.stateOf("make")).toBe("running");
  await startWorkerProcess();
  await vi.waitFor(() => expect(computer.stateOf("make")).toBe("stopped"), 60_000);
  expect((await read(mira, target)).run.status).toBe("stopped");
  expect(computer.started).toEqual(["make"]);
});

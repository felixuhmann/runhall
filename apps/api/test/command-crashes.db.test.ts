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
import type { Person } from "./harness.ts";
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

it("a worker that dies after it attached a file leaves one file", { timeout: 90_000 }, async () => {
  const { computer, first, workspaceId, ask, kinds } = await office();
  computer.files.set("report.csv", Buffer.from("a,b"));
  // The file is in the thread, and the result that says so waits for this lock.
  await unrestricted(async (tx) => {
    await tx.$executeRaw`CREATE FUNCTION attached() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(4900); RETURN NEW; END $$`;
    await tx.$executeRaw`CREATE TRIGGER attached BEFORE INSERT ON event FOR EACH ROW
      WHEN (NEW.kind = 'result') EXECUTE FUNCTION attached()`;
  });
  try {
    const target = await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(4900)`;
        const asked = await ask([{ name: "attach_file", input: { path: "~/report.csv" } }]);
        await vi.waitFor(() => untilBlocked(tx), 30_000);
        expect((await stored(workspaceId)).files).toHaveLength(1);
        await first.end("SIGKILL");
        return asked;
      },
      { timeout: 40_000 },
    );
    await vi.waitFor(() => expect(kinds()).resolves.toEqual(["sent"]));
    await startWorkerProcess();
    expect(changes(await untilRun(mira, target, "complete"))).toMatchObject([
      { kind: "file", file: { name: "report.csv" } },
    ]);
    expect((await stored(workspaceId)).files).toHaveLength(1);
    await expect(kinds()).resolves.toEqual(["sent", "result"]);
  } finally {
    await unrestricted(async (tx) => {
      await tx.$executeRaw`DROP TRIGGER attached ON event`;
      await tx.$executeRaw`DROP FUNCTION attached()`;
    });
  }
});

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

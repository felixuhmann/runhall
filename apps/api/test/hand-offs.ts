import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { expect, vi } from "vite-plus/test";
import { z } from "zod";
import { found, pickModel, stored, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

const receipt = z.object({ step: z.int(), output: z.string() });
const report = z.object({
  done: z.array(z.object({ taskId: z.uuid(), state: z.literal("complete") })),
});

/** Each request makes two separate calls in one step, each with a single task. */
export async function handOffs(owner: Person, count: number) {
  const workspaceId = await found(owner);
  const model = await pickModel(owner, workspaceId, "teammate");
  const agentId = randomUUID();
  await owner.ask(
    api.agents.create,
    { workspaceId, agentId },
    {
      name: "Research",
      instructions: "Prepare the report.",
      model,
      face: "📊",
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  const targets = Array.from({ length: count }, () => ({
    workspaceId,
    conversationId: randomUUID(),
  }));
  const question =
    "Calls: " +
    JSON.stringify(
      ["One", "Two"].map((title) => ({
        name: "delegate",
        input: { tasks: [{ title, task: "Wait 500" }] },
      })),
    );
  const start = () =>
    Promise.all(
      targets.map((target) =>
        owner.ask(endpoints.ask, target, {
          agentId,
          shared: true,
          question,
          files: [],
          skills: [],
        }),
      ),
    );
  const finished = () =>
    unrestricted(async (tx) => {
      const reports = await tx.task.count({ where: { workspaceId, reportedAt: { not: null } } });
      return (
        reports === 2 * count &&
        (await tx.run.count({ where: { workspaceId, status: { not: "complete" } } })) === 0
      );
    });
  /** Until a worker is busy, or all is done. */
  const untilWorking = () =>
    vi.waitFor(async () => {
      const running = await unrestricted((tx) =>
        tx.run.count({ where: { workspaceId, status: "running" } }),
      );
      expect(running > 0 || (await finished())).toBe(true);
    });
  const untilFinished = () =>
    vi.waitFor(async () => expect(await finished()).toBe(true), {
      timeout: 180_000,
      interval: 100,
    });
  const check = async () => {
    const { tasks, runs, log } = await stored(workspaceId);
    expect(tasks).toHaveLength(count * 2);
    for (const { conversationId } of targets) {
      const events = log.filter((it) => it.conversationId === conversationId);
      const own = tasks
        .filter((it) => it.callerConversationId === conversationId)
        .toSorted((a, b) => a.title.localeCompare(b.title));
      expect(own.map((it) => it.title)).toEqual(["One", "Two"]);
      const receipts = events.filter((it) => it.kind === "result");
      expect(receipts).toHaveLength(2);
      for (const [index, task] of own.entries()) {
        const { step, output } = receipt.parse(receipts[index]?.content);
        expect(step).toBe(task.step);
        expect(output).toContain(task.id);
      }
      const results = events.filter((it) => it.kind === "results");
      expect(results).toHaveLength(1);
      const { done } = report.parse(results[0]?.content);
      expect(done.map((it) => it.taskId).toSorted()).toEqual(own.map((it) => it.id).toSorted());
    }
    for (const { conversationId } of tasks) {
      expect(log.filter((it) => it.conversationId === conversationId).map((it) => it.kind)).toEqual(
        ["task", "step"],
      );
    }
    return runs;
  };
  return { start, finished, untilWorking, untilFinished, check };
}

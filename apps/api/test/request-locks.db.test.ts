import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import { allow, calls, delegate, jay, onlyCard, owner, team } from "./cards.ts";
import { holdAnswer, read, say, stop, stored, unrestricted, untilBlocked } from "./harness.ts";

it("lets a call, a finished task, a rule, an agent, Stop and a removal take turns", async () => {
  const { ask, create, setRule, workspaceId } = await team();
  const lawyer = await create("Lawyer");
  const address = { workspaceId, agentId: lawyer };
  const { name, face, newest } = await owner.ask(api.agents.read, address, null);

  // The thread and then its task have these words in their first request.
  const words = randomUUID();
  const asking = holdAnswer(words);
  const target = await ask(calls(delegate(words)));
  await asking.entered;
  const task = holdAnswer(words);
  asking.release();
  try {
    await task.entered;
    await setRule("ask");
    await say(owner, target, calls(delegate("Wait forever", lawyer)));
    const card = await onlyCard(target);

    const changes = await unrestricted(async (tx) => {
      // The allowed call has all its locks when it saves the new task.
      await tx.$executeRaw`LOCK TABLE "task" IN EXCLUSIVE MODE`;
      await allow(owner, target, card);
      await untilBlocked(tx);
      task.release();
      await untilBlocked(tx, 2);
      const off = setRule("off", "ask");
      const saved = owner.ask(api.agents.save, address, {
        skillIds: [],
        name: "Marketing",
        face,
        instructions: "Write a post.",
        model: newest.model ?? { connectionId: "", model: "" },
        base: { version: 1, name, face },
      });
      await untilBlocked(tx, 4);
      const stopped = stop(owner, target);
      await untilBlocked(tx, 5);
      const removed = owner.ask(endpoints.removeMember, { workspaceId, userId: jay.id }, null);
      await untilBlocked(tx, 6);
      return [off, saved, stopped, removed];
    });
    await Promise.all(changes);
  } finally {
    asking.release();
    task.release();
  }

  await vi.waitFor(async () => {
    const { requests, tasks, toolRules, members } = await stored(workspaceId);
    expect(requests).toMatchObject([{ state: "allowed", isDone: true }]);
    expect(toolRules).toMatchObject([{ rule: "off" }]);
    expect(members.map(({ userId }) => userId)).toEqual([owner.id]);
    expect(tasks).toHaveLength(2);
    expect(tasks.every(({ endedAt }) => endedAt !== null)).toBe(true);
    const { run } = await read(owner, target);
    expect(["complete", "stopped"]).toContain(run.status);
  }, 15_000);
  await expect(owner.ask(api.agents.read, address, null)).resolves.toMatchObject({
    name: "Marketing",
  });
});

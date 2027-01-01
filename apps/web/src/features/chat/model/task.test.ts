import type { Task } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { labelOfTask, timeTaken } from "./task-text.ts";
import { choicesFor, leadsToPause } from "./task.ts";

const agent = { id: "a", name: "Finance", face: "🧮" };
const task: Task = {
  id: "t",
  step: 2,
  title: "Sum up May",
  agent,
  conversationId: "c",
  state: "waiting",
  reason: "repeated_call",
  waitingOn: agent,
  since: "2026-12-27T09:00:00.000Z",
  endedAt: null,
  open: true,
  activity: null,
};
const reachable = { isRefused: false, isOutOfReach: false };
const usedUp = { kind: "budget_used_up" as const, provider: "OpenRouter" };
const failed = (because: "extra_usage" | "signed_out"): Task["reason"] => ({
  kind: "plan_failed",
  harness: "codex",
  because,
  device: "Laptop",
  resetsAt: null,
});

describe("what can be done about a task in its row", () => {
  it("continues or stops from there", () => {
    const all = { mayContinue: true, mayPick: false, mayStop: true, goesOnThere: false };
    expect(choicesFor(task, reachable)).toMatchObject(all);
    expect(choicesFor({ ...task, reason: "request" }, reachable).mayContinue).toBe(false);
    expect(choicesFor({ ...task, state: "working", reason: null }, reachable)).toMatchObject({
      mayContinue: false,
      mayStop: true,
    });
    expect(choicesFor({ ...task, state: "stopped", reason: "deleted" }, reachable)).toMatchObject({
      mayContinue: false,
      mayStop: false,
      needsHelp: false,
    });
  });

  it("offers another model beside Continue when a budget is used up, or Continue was refused", () => {
    const both = { mayContinue: true, mayPick: true };
    expect(choicesFor({ ...task, reason: usedUp }, reachable)).toMatchObject({
      ...both,
      usedUp: "OpenRouter",
    });
    expect(choicesFor(task, { ...reachable, isRefused: true })).toMatchObject(both);
  });

  it("leads to the thread for a model or a plan, or to someone who can open it", () => {
    for (const reason of ["model_removed" as const, failed("signed_out")]) {
      expect(choicesFor({ ...task, reason }, reachable)).toMatchObject({
        goesOnThere: true,
        mayContinue: true,
        needsHelp: false,
      });
      expect(choicesFor({ ...task, reason }, { ...reachable, isOutOfReach: true })).toMatchObject({
        mayContinue: false,
        needsHelp: true,
      });
    }
    expect(choicesFor({ ...task, reason: failed("extra_usage") }, reachable).triesAgain).toBe(true);
    expect(choicesFor({ ...task, reason: failed("signed_out") }, reachable).triesAgain).toBe(false);
  });
});

it("finds the way to the paused thread by its reason and its agent", () => {
  const above = { ...task, id: "u", agent: { ...agent, id: "b" } };
  expect(leadsToPause(above, task)).toBe(true);
  expect(leadsToPause({ ...above, state: "working" }, task)).toBe(false);
  expect(leadsToPause({ ...above, reason: usedUp }, task)).toBe(false);
  expect(leadsToPause({ ...above, waitingOn: above.agent }, task)).toBe(false);
});

it("names the agent that a task waits for, and how long it took", () => {
  expect(labelOfTask(task)).toMatch(/^Paused\. /u);
  expect(labelOfTask({ ...task, waitingOn: { ...agent, id: "b", name: "Legal" } })).toMatch(
    /^Legal is paused\. /u,
  );
  const start = Date.parse(task.since);
  expect(timeTaken(task, start + 45_900)).toBe("45s");
  expect(timeTaken(task, start - 5000)).toBe("0s");
  expect(timeTaken({ ...task, endedAt: "2026-12-27T09:03:12.000Z" }, start)).toBe("3m 12s");
});

import type { RequestCard } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { choiceOf, isCounted, mergeRequests, outcomeOf, progressOf, stepIn } from "./requests.ts";

const mira = { id: "aaaaaaaa-6f0c-4d0e-9d3b-0a4a3c1f7e11", name: "Mira" };
const task = "4d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11";
const top = "5d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11";
const card = (part: Partial<RequestCard> = {}): RequestCard => ({
  id: "11111111-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  kind: "approval",
  conversationId: task,
  threads: [
    { conversationId: task, step: 2 },
    { conversationId: top, step: 7 },
  ],
  agent: { id: task, name: "Research", face: "📊" },
  tool: "Hand work to agents",
  title: "Hand over a task",
  asked: null,
  since: "2026-12-26T10:00:00.000Z",
  state: "open",
  by: null,
  at: null,
  answers: null,
  allowance: null,
  isStillAllowed: false,
  routine: null,
  connected: null,
  mac: null,
  canAllowAlways: true,
  asksEachTime: false,
  isPublic: true,
  reason: null,
  result: null,
  isDone: null,
  ...part,
});
const decided = (part: Partial<RequestCard>) =>
  card({ by: mira, at: "2026-12-26T10:01:00.000Z", ...part });

describe("a card", () => {
  it("never opens again when older news arrives late", () => {
    const allowed = decided({ state: "allowed", allowance: "once" });
    expect(mergeRequests([allowed], [card()])).toEqual([allowed]);
    expect(mergeRequests([card()], [allowed])).toEqual([allowed]);
    const done = { ...allowed, result: "Handed over." };
    expect(mergeRequests([allowed], [done])).toEqual([done]);
  });

  it("says that an allowed call waits for the device, for pages and for the Mac alike", () => {
    const allowed = decided({ state: "allowed", allowance: "once" });
    const onMac = { ...allowed, mac: "waiting" as const };
    const waits = { text: "It happens when Studio is back.", isBusy: false };
    expect(progressOf(allowed, "Studio")).toEqual(waits);
    expect(progressOf(onMac, "Studio")).toEqual(waits);
    expect(progressOf(allowed, null)).toEqual({ text: "Doing it now", isBusy: true });
    expect(progressOf(onMac, null)).toEqual({
      text: "Waits until Research does it",
      isBusy: false,
    });
    expect(progressOf({ ...allowed, result: "Saved.", isDone: true }, "Studio")).toBeNull();
    expect(progressOf(card(), "Studio")).toBeNull();
  });

  it("stands under the step that asked, and above that where the work was handed over", () => {
    expect(stepIn(card(), task)).toBe(2);
    expect(stepIn(card(), top)).toBe(7);
    expect(stepIn(card({ threads: [] }), top)).toBeUndefined();
  });

  it("says who decided what", () => {
    expect(outcomeOf(card())).toBeNull();
    expect(outcomeOf(decided({ state: "allowed", allowance: "once" }))).toBe(
      "Allowed once by Mira",
    );
    expect(outcomeOf(decided({ state: "allowed", allowance: "thread" }))).toBe(
      "Allowed by Mira for one thread and its tasks",
    );
    expect(outcomeOf(decided({ state: "declined" }))).toBe("Not allowed by Mira");
    expect(outcomeOf(card({ state: "closed" }))).toBe("Closed without a decision");
    expect(outcomeOf(card({ state: "expired" }))).toBe("Expired");
    const routine = { id: top, name: "Weekly" };
    expect(outcomeOf(decided({ state: "allowed", allowance: "routine", routine }))).toBe(
      "Allowed by Mira in the routine “Weekly”",
    );
  });
});

describe("a decision", () => {
  const no = { decision: "decline", reason: "Not now" } as const;
  const yes = { decision: "allow", allowance: "once" } as const;

  it("counts only when the card has it from this person", () => {
    const declined = decided({ state: "declined", reason: "Not now" });
    expect(isCounted(declined, mira.id, no)).toBe(true);
    expect(isCounted(declined, mira.id, { ...no, reason: "Never" })).toBe(false);
    expect(isCounted(declined, mira.id, yes)).toBe(false);
    expect(isCounted(declined, top, no)).toBe(false);
    const answered = decided({ kind: "question", state: "answered", answers: ["May"] });
    expect(isCounted(answered, mira.id, { decision: "answer", answers: ["May"] })).toBe(true);
    expect(isCounted(answered, mira.id, { decision: "answer", answers: ["June"] })).toBe(false);
  });
});

const press = (key: string, more = {}) => ({
  key,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...more,
});

describe("the keys of a question", () => {
  it("pick a choice once, and only one that is there", () => {
    const choices = ["May", "June"];
    expect(choiceOf(press("2"), choices)).toBe("June");
    expect(choiceOf(press("3"), choices)).toBeUndefined();
    expect(choiceOf(press("Enter"), choices)).toBeUndefined();
    expect(choiceOf(press("1", { repeat: true }), choices)).toBeUndefined();
    expect(choiceOf(press("1", { metaKey: true }), choices)).toBeUndefined();
  });
});

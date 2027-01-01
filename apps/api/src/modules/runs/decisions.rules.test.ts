import { describe, expect, it } from "vite-plus/test";
import { isPlanOut, isTooFar, outcomeOf } from "./decisions.rules.ts";
import { HAND_OFFS } from "./limits.rules.ts";

const content = {
  kind: "questions",
  questions: [
    { question: "Which one?", choices: [] },
    { question: "When?", choices: [] },
  ],
};
const question = { kind: "question", content };
const approval = { kind: "approval", content };
const allow = { decision: "allow", allowance: "once" } as const;

describe("what a person decides about a card", () => {
  it("puts each answer beside its question", () => {
    expect(outcomeOf(question, { decision: "answer", answers: ["A", "Now"] })).toEqual({
      saved: { state: "answered", answers: ["A", "Now"] },
      told: {
        kind: "answer",
        answers: [
          { question: "Which one?", text: "A" },
          { question: "When?", text: "Now" },
        ],
      },
    });
  });

  it("is refused when it does not fit the card", () => {
    const refused = expect.objectContaining({ code: "invalid" });
    const tries = [
      () => outcomeOf(question, { decision: "answer", answers: ["A"] }),
      () => outcomeOf(question, allow),
      () => outcomeOf(approval, { decision: "answer", answers: ["A", "Now"] }),
      () => outcomeOf({ ...question, kind: "takeover" }, allow),
    ];
    for (const attempt of tries) {
      expect(attempt).toThrow(refused);
    }
  });

  it("keeps how far an approval goes and why a call was declined", () => {
    expect(outcomeOf(approval, allow)).toEqual({
      saved: { state: "allowed", allowance: "once" },
      told: { kind: "allow" },
    });
    expect(outcomeOf(approval, { decision: "decline", reason: "Not now" })).toEqual({
      saved: { state: "declined", reason: "Not now" },
      told: { kind: "decline", reason: "Not now" },
    });
  });
});

it("counts hand-offs only when an agent decided", () => {
  expect(isTooFar(null)).toBe(false);
  expect(isTooFar(HAND_OFFS)).toBe(false);
  expect(isTooFar(HAND_OFFS + 1)).toBe(true);
});

it("knows a run that waits for the plan or key of its person", () => {
  const reason = {
    kind: "plan_failed",
    because: "limit",
    harness: "claude",
    device: "Mac",
    resetsAt: null,
  } as const;
  expect(isPlanOut({ status: "paused", reason })).toBe(true);
  expect(isPlanOut({ status: "running", reason })).toBe(false);
  expect(isPlanOut({ status: "paused", reason: "too_many_steps" })).toBe(false);
});

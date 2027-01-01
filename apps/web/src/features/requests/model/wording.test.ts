import { describe, expect, it } from "vite-plus/test";
import { card, decided } from "./requests.fixtures.ts";
import { describeAsking, describeUnsent, labelOf } from "./wording.ts";

describe("the head of a card", () => {
  it("says what the agent wants, and whether it still does", () => {
    expect(describeAsking(card())).toBe("Research needs your permission");
    expect(describeAsking(decided({ state: "allowed" }))).toBe("Research asked for permission");
    expect(describeAsking(card({ kind: "takeover" }))).toBe("Research asked you to take over");
    expect(describeAsking(card({ kind: "question" }))).toBe("Research asks");
    expect(describeAsking(card({ kind: "question", asked: "Ana" }))).toBe("Research asks Ana");
  });

  it("is named after what the agent asks or wants to do", () => {
    expect(labelOf(card())).toBe("Research: Hand over a task");
    expect(labelOf(card({ kind: "question", title: "Which month?" }))).toBe(
      "Research asks: Which month?",
    );
  });
});

describe("what did not count", () => {
  const unsent = { kind: "approval", by: "Mira", isLate: false, hasWords: true } as const;

  it("says who was first, and whether a decision or only words were lost", () => {
    expect(describeUnsent(unsent)).toBe("Mira decided first. This was not sent:");
    expect(describeUnsent({ ...unsent, kind: "question" })).toBe(
      "Mira answered first. This was not sent:",
    );
    expect(describeUnsent({ ...unsent, isLate: true })).toBe(
      "Mira was faster, so your decision did not count.",
    );
  });

  it("says that nobody decided", () => {
    const closed = { ...unsent, by: undefined };
    expect(describeUnsent(closed)).toBe("This was closed before you decided. This was not sent:");
    expect(describeUnsent({ ...closed, isLate: true, hasWords: false })).toBe(
      "This was closed before you decided.",
    );
  });
});

import { describe, expect, it } from "vite-plus/test";
import { isCounted, nothingWritten, widerAllowances, wordsOf } from "./decision.ts";
import { card, decided, mira, top } from "./requests.fixtures.ts";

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

describe("what someone wrote", () => {
  it("is every answer and the reason, each on a line, without the empty ones", () => {
    expect(wordsOf(nothingWritten)).toBe("");
    const answers = [
      { text: "The board", isOwn: false },
      { text: " ", isOwn: true },
      { text: "Salaries", isOwn: true },
    ];
    expect(wordsOf({ answers: { at: 2, answers }, reason: "Not now" })).toBe(
      "The board\nSalaries\nNot now",
    );
  });
});

const offered = (part: Parameters<typeof card>[0]) =>
  widerAllowances(card(part)).map(({ allowance }) => allowance);

const always = (isPublic: boolean) => widerAllowances(card({ isPublic })).at(-1)?.about;

describe("what someone can allow beyond one call", () => {
  it("is the thread, and the routine and always only where they can be", () => {
    const routine = { id: top, name: "Weekly" };
    expect(offered({ canAllowAlways: false })).toEqual(["thread"]);
    expect(offered({ canAllowAlways: false, routine })).toEqual(["thread", "routine"]);
    expect(offered({ routine })).toEqual(["thread", "routine", "always"]);
  });

  it("says for whom Always counts", () => {
    const free = "“Hand work to agents” needs no permission for anything Research has access to";
    expect(always(true)).toBe(`${free}, for everyone who uses it.`);
    expect(always(false)).toBe(`${free}, when it works for you.`);
  });
});

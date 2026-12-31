import { expect, it } from "vite-plus/test";
import { openCalled, whyNot } from "./suggestions.rules.ts";

const suggested = (
  name: string,
  state: "open" | "added" | "dismissed" = "open",
  privateTo: string | null = "jay",
) => ({
  state,
  privateTo,
  content: {
    name,
    instruction: "Look.",
    when: [{ on: "once", at: "2027-01-07T09:00", timeZone: "UTC" }],
    runsLeft: null,
    computer: null,
    alsoHear: [],
    isShared: privateTo === null,
    answersHere: false,
  },
});
const idea = { name: "Quiet deals", privateTo: "jay" };

it("suggests nothing twice, whatever became of it", () => {
  expect(whyNot(idea, [], [])).toBeNull();
  expect(whyNot(idea, [{ name: "quiet deals" }], [])).toContain("You have a routine");
  expect(whyNot(idea, [], [suggested(" QUIET deals")])).toContain("still waits");
  expect(whyNot(idea, [], [suggested("Quiet deals", "dismissed")])).toContain("was dismissed");
  // One that was added and deleted since is no new idea either.
  expect(whyNot(idea, [], [suggested("Quiet deals", "added")])).toContain("was added");
});

it("leaves three to the same people, and no more", () => {
  const two = [suggested("One"), suggested("Two"), suggested("Old", "dismissed")];
  expect(whyNot(idea, [], [...two, suggested("Theirs", "open", null)])).toBeNull();
  expect(whyNot(idea, [], [...two, suggested("Three")])).toContain("One, Two, Three");
});

it("finds what a person says yes to only among what waits for the same readers", () => {
  const mine = suggested("Quiet deals");
  expect(openCalled([suggested("Quiet deals", "open", null), mine], idea)).toBe(mine);
  expect(openCalled([suggested("Quiet deals", "dismissed")], idea)).toBeUndefined();
});

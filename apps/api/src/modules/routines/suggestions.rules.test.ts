import { expect, it } from "vite-plus/test";
import { whyNot } from "./suggestions.rules.ts";

const NAME = "Quiet deals";
const nothing = { routines: [], before: undefined, waiting: [] };

it("suggests nothing twice, whatever became of it", () => {
  expect(whyNot(NAME, nothing)).toBeNull();
  expect(whyNot(NAME, { ...nothing, routines: [{ name: "quiet deals" }] })).toContain(
    "You have a routine",
  );
  const after = (state: "open" | "added" | "dismissed") =>
    whyNot(NAME, { ...nothing, before: { state } });
  expect(after("open")).toContain("still waits");
  expect(after("dismissed")).toContain("was dismissed");
  // One that was added and deleted since is no new idea either.
  expect(after("added")).toContain("was added");
});

it("leaves three to the same people, and no more", () => {
  expect(whyNot(NAME, { ...nothing, waiting: ["One", "Two"] })).toBeNull();
  expect(whyNot(NAME, { ...nothing, waiting: ["One", "Two", "Three"] })).toContain(
    "One, Two, Three",
  );
});

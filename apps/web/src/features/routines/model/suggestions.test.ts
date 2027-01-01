import { createRoutineInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { valuesOf } from "./form.ts";
import { routine } from "./routine.fixtures.ts";
import { suggestion } from "./suggestion.fixtures.ts";
import { asSuggested, fieldsOf, isAsSent, problemOf, settledText } from "./suggestions.ts";

const ZONE = "Europe/Vienna";

it("adds exactly what the card shows", () => {
  const it = suggestion({ runsLeft: 4, isShared: true });
  const { answersHere: _, ...choices } = it.content;
  expect(asSuggested(it)).toEqual({ ...choices, id: it.id, agentId: it.agent.id });
  expect(createRoutineInput.strict().safeParse(asSuggested(it)).success).toBe(true);
});

it("shows the whole instruction, when it runs, where it answers and who gets it", () => {
  const instruction = "Look. ".repeat(500).trim();
  const fields = new Map(
    fieldsOf(
      suggestion(
        { instruction, isShared: true, runsLeft: 4, answersHere: true, alsoHear: ["a"] },
        { alsoHear: [{ id: "a", name: "Jay" }] },
      ),
      ZONE,
    ).map(({ name, value }) => [name, value]),
  );
  expect(fields.get("Instruction")).toBe(instruction);
  expect(fields.get("When to run")).toMatch(/^Fridays at 16:00, Vienna time\. First run /u);
  expect(Object.fromEntries(fields)).toMatchObject({
    "How often": "4 runs left",
    "Answers in": "This thread",
    "Who can use it": "Everyone with access to Cleo",
    "Also hears about it": "Jay",
  });
  expect(fields.has("Where it runs")).toBe(false);
  const own = fieldsOf(suggestion(), ZONE).map(({ value }) => value);
  expect(own).toEqual(expect.arrayContaining(["Only me", "A new thread for each run"]));
});

it("says why it cannot be added as it is", () => {
  expect(problemOf(suggestion(), ZONE)).toBeNull();
  const passed = suggestion({ when: [{ on: "once", at: "2020-01-07T09:00", timeZone: ZONE }] });
  expect(problemOf(passed, ZONE)).toContain("Give a time after that");
  const label = { id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e24", name: null };
  const gone = suggestion({ when: [{ on: "event", event: "issue_labeled", only: { label } }] });
  expect(problemOf(gone, ZONE)).toBe("Something that its start names was deleted.");
  // The card still says when it was meant to run, without a first run.
  expect(fieldsOf(passed, ZONE)).toContainEqual({
    name: "When to run",
    value: "Once, on Tue 7 Jan at 09:00, Europe/Vienna",
  });
  expect(fieldsOf(gone, ZONE)).toContainEqual({
    name: "When to run",
    value: "When an issue gets the label (deleted)",
  });
});

it("knows a routine that an earlier try added with other settings", () => {
  const made = routine({ isShared: true });
  const values = valuesOf(made);
  const sent = { agentId: made.agent.id, isShared: true, values };
  const here = { userId: "mira", answersHere: false };
  expect(isAsSent(made, sent, here)).toBe(true);
  expect(isAsSent(made, { ...sent, values: { ...values, instruction: "No." } }, here)).toBe(false);
  expect(isAsSent(made, { ...sent, isShared: false }, here)).toBe(false);
  // The owner hears of it anyway, and a thread on a computer runs there without a choice.
  expect(isAsSent(made, { ...sent, values: { ...values, alsoHear: ["mira"] } }, here)).toBe(true);
  const inThread = routine({ computer: { name: "Laptop", model: null } });
  const own = { agentId: made.agent.id, isShared: inThread.isShared, values };
  expect(isAsSent(inThread, own, { ...here, answersHere: true })).toBe(true);
});

it("says who decided", () => {
  const settledBy = { id: "mira", name: "Mira" };
  expect(settledText({ state: "open", settledBy: null }, "mira")).toBeNull();
  expect(settledText({ state: "added", settledBy }, "mira")).toBe("Added by you");
  expect(settledText({ state: "dismissed", settledBy }, "jay")).toBe("Dismissed by Mira");
});

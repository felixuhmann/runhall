import { expect, it } from "vite-plus/test";
import { resultsMessage, stateOf } from "./task.ts";

it("keeps a task open until it has used every report, even one this instant committed", () => {
  const run = { status: "complete", reason: null } as const;
  expect(stateOf(run, [{ state: "waiting" }, { state: "complete" }]).state).toBe("working");
  expect(stateOf(run, [{ state: "waiting" }])).toEqual({ state: "waiting", waitingFor: "subtask" });
  expect(stateOf(run, []).state).toBe("complete");
});

it("leaves short reports intact and shares the remaining space between long ones", () => {
  const text = resultsMessage(
    {
      done: ["Short", "X".repeat(9000), "Y".repeat(18_000)].map((answer, index) => ({
        taskId: String(index),
        agent: "id",
        title: "Draft",
        state: "complete",
        text: answer,
      })),
      waiting: [],
    },
    new Map([["id", "Finance"]]),
  );
  expect(text).toContain("Short");
  expect(text.match(/First 799[78] of/gu)).toHaveLength(2);
  expect(text).toContain("Read the rest with tasks.");
});

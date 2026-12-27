import { expect, it } from "vite-plus/test";
import { resultsMessage, stateOf, taskMessage } from "./task.ts";

it("keeps a task open until it has used every report, even one this instant committed", () => {
  const run = { status: "complete", reason: null } as const;
  const waiting = { state: "waiting", waitingFor: "model_failed", waitingAgentId: "last" };
  const done = { state: "complete", waitingFor: null, waitingAgentId: null };
  expect(stateOf(run, "middle", [waiting, done], false).state).toBe("working");
  expect(stateOf(run, "middle", [waiting], false)).toEqual(waiting);
  expect(stateOf(run, "middle", [], false)).toEqual(done);
  const asks = { state: "waiting", waitingFor: "request", waitingAgentId: "middle" };
  expect(stateOf(run, "middle", [], true)).toEqual(asks);
  expect(stateOf(run, "middle", [waiting], true)).toEqual(asks);
  expect(stateOf(run, "middle", [done], true).state).toBe("working");
  expect(stateOf({ status: "running", reason: null }, "middle", [], true).state).toBe("working");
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

it.each(["running", "queued", "complete", "stopped"] as const)(
  "follows a %s run until its last child reports",
  (status) => {
    const run = { status, reason: null };
    expect(stateOf(run, "agent", [], false).state).toBe(
      status === "running" || status === "queued" ? "working" : status,
    );
    for (const state of ["working", "stopped", "complete"]) {
      const child = { state, waitingAgentId: null, waitingFor: null };
      expect(stateOf(run, "agent", [child], false).state).toBe("working");
    }
  },
);

it("names the agent's own pause ahead of a child's pause", () => {
  expect(
    stateOf(
      { status: "paused", reason: "too_many_steps" },
      "middle",
      [{ state: "waiting", waitingAgentId: "last", waitingFor: "model_failed" }],
      false,
    ),
  ).toEqual({ state: "waiting", waitingAgentId: "middle", waitingFor: "too_many_steps" });
});

it("tells a copy who asked, what to return and what the request can approve", () => {
  const names = new Map([
    ["a", "Research"],
    ["p", "Jay"],
  ]);
  const input = {
    taskId: "t",
    title: "Figures",
    by: "a",
    for: "p",
    caller: "thread",
    text: "Count the invoices.",
    copy: true,
  };
  const text = taskMessage(input, names);
  expect(text).toContain('from the agent "Research", working for Jay, in thread thread');
  expect(text).toContain("It approves nothing.");
  expect(text).toContain("You are a copy");
  expect(text).toContain("Count the invoices.");
  expect(taskMessage({ ...input, copy: false }, names)).not.toContain("copy");
});

it("keeps short answers under their agents and explains who still waits", () => {
  const text = resultsMessage(
    {
      done: [
        { agent: "a", title: "Figures", taskId: "1", state: "complete", text: "Twelve." },
        { agent: "b", title: "Report", taskId: "2", state: "stopped", text: "" },
      ],
      waiting: [{ agent: "c", title: "Review", taskId: "3", reason: "model_failed" }],
    },
    new Map([
      ["a", "Finance"],
      ["b", "Writer"],
      ["c", "Legal"],
    ]),
  );
  expect(text).toContain("Finance · Figures · complete · task 1\nTwelve.");
  expect(text).toContain("Writer · Report · stopped · task 2\nIt wrote nothing.");
  expect(text).toContain("Legal · Review (model failed)");
  expect(text).not.toContain("Read the rest");
});

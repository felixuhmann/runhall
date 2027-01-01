import { expect, it } from "vite-plus/test";
import { stateOf } from "./tasks.rules.ts";
import { resultsMessage, taskMessage } from "./tasks.text.ts";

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
        files: [],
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
    routineId: null,
    caller: "thread",
    text: "Count the invoices.",
    copy: true,
    files: [{ id: "0a1b2c3d-0000-4000-8000-000000000000", name: "may.csv", size: 12 }],
  };
  const text = taskMessage(input, names);
  expect(text).toContain('from the agent "Research", working for Jay, in thread thread');
  expect(text).toContain("It approves nothing.");
  expect(text).toContain("You are a copy");
  expect(text).toContain(
    "Count the invoices.\n\n[Sent with files: inputs/0a1b2c3d/may.csv (12 bytes)]",
  );
  expect(taskMessage({ ...input, copy: false }, names)).not.toContain("copy");
});

it("never writes undefined for someone whose name nobody knows", () => {
  const one = { agent: "a", title: "Figures", taskId: "1" };
  const questions = [{ requestId: "q", questions: [{ question: "Which month?", choices: [] }] }];
  const task = { ...one, routineId: null, caller: "thread", text: "Count.", copy: false };
  const texts = [
    taskMessage({ ...task, by: "a", for: "p", files: [] }, new Map()),
    resultsMessage(
      {
        done: [{ ...one, state: "complete", text: "Twelve.", files: [] }],
        waiting: [
          { ...one, reason: "request", questions },
          { ...one, reason: "model_failed", questions: [] },
        ],
      },
      new Map(),
    ),
  ];
  expect(texts.join("\n")).not.toContain("undefined");
  expect(texts[0]).toContain('from the agent "Someone", working for Someone');
});

it("keeps short answers under their agents and explains who still waits", () => {
  const files = [{ id: "0a1b2c3d-0000-4000-8000-000000000000", name: "sum.csv", size: 12 }];
  const text = resultsMessage(
    {
      done: [
        { agent: "a", title: "Figures", taskId: "1", state: "complete", text: "Twelve.", files },
        { agent: "b", title: "Report", taskId: "2", state: "stopped", text: "", files: [] },
      ],
      waiting: [
        { agent: "c", title: "Review", taskId: "3", reason: "model_failed", questions: [] },
      ],
    },
    new Map([
      ["a", "Finance"],
      ["b", "Writer"],
      ["c", "Legal"],
    ]),
  );
  expect(text).toContain(
    "Finance · Figures · complete · task 1\nTwelve.\n\n[Sent with files: inputs/0a1b2c3d/sum.csv (12 bytes)]",
  );
  expect(text).toContain("Writer · Report · stopped · task 2\nIt wrote nothing.");
  expect(text).toContain("Legal · Review (model failed)");
  expect(text).not.toContain("Read the rest");
});

it("shows what a task asks with its choices, and does not call the work done", () => {
  const asking = {
    agent: "a",
    title: "Figures",
    taskId: "1",
    reason: "request" as const,
    questions: [
      {
        requestId: "q",
        questions: [
          { question: "Which month?", choices: ["May", "June"] },
          { question: "Which year?", choices: [] },
        ],
      },
    ],
  };
  const text = resultsMessage({ done: [], waiting: [asking] }, new Map([["a", "Finance"]]));
  expect(text).toContain(
    "## Finance · Figures · asks · task 1 · question q\n1. Which month? (May / June)\n2. Which year?",
  );
  expect(text).toContain("The people here see these questions on a card too");
  expect(text).not.toContain("Still waiting for a person");
  expect(text).not.toContain("is done");
  const done = { ...asking, state: "complete" as const, text: "42", files: [] };
  const mixed = resultsMessage({ done: [done], waiting: [asking] }, new Map());
  expect(mixed).toContain("Some tasks are still waiting.");
  expect(resultsMessage({ done: [done], waiting: [] }, new Map())).not.toContain("still waiting");
  const decision = resultsMessage(
    { done: [], waiting: [{ ...asking, questions: [] }] },
    new Map([["a", "Finance"]]),
  );
  expect(decision).toContain("Still waiting for a person: Finance · Figures (a card is open).");
  expect(decision).not.toContain("give it with tasks");
});

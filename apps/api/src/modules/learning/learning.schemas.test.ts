import { expect, it } from "vite-plus/test";
import type { RunEvent } from "../runs/history.rules.ts";
import { askersOf } from "./learning.schemas.ts";

const [MIRA, JAY] = [
  "00000000-0000-4000-8000-000000000001",
  "00000000-0000-4000-8000-000000000002",
];
const REQUEST = "00000000-0000-4000-8000-00000000000a";

const log = (...rows: Array<[runId: string, event: RunEvent]>) =>
  rows.map(([runId, event], index) => ({ runId, event, position: index + 1 }));
const asks = (by: string): RunEvent => ({
  kind: "question",
  content: { text: "Go", by, for: null, routineId: null, delegateTo: null, files: [], skills: [] },
});
const step = (seen: number): RunEvent => ({
  kind: "step",
  content: {
    connectionId: REQUEST,
    model: "scripted",
    tokens: { input: 1, output: 1 },
    cost: null,
    milliseconds: 1,
    claim: 1,
    instructions: 1,
    messages: [],
    seen,
    note: null,
  },
});
const says = (by: string): RunEvent => ({
  kind: "message",
  content: {
    id: REQUEST,
    text: "Also this",
    by,
    for: null,
    routineId: null,
    delegateTo: null,
    files: [],
    skills: [],
  },
});
const decides = (by: string, at: number, isAnswer: boolean): RunEvent => ({
  kind: "decided",
  content: {
    requestId: REQUEST,
    step: at,
    call: 1,
    tool: "ask_person",
    by,
    for: null,
    routineId: null,
    decision: isAnswer
      ? { kind: "answer", answers: [{ question: "Which?", text: "May" }] }
      : { kind: "allow" },
  },
});

it("acts on the words of everyone who wrote in the run before the model answered", () => {
  const before = [
    ["one", asks(JAY)],
    ["one", step(1)],
    ["two", asks(MIRA)],
    ["two", says(JAY)],
  ] as Array<[string, RunEvent]>;
  expect(askersOf(log(...before, ["two", step(3)]), 5)).toEqual([MIRA]);
  expect(askersOf(log(...before, ["two", step(4)]), 5)).toEqual([MIRA, JAY]);
});

it("counts a note that the model read for the first time, and no older or later one", () => {
  const note: RunEvent = {
    kind: "note",
    content: { id: REQUEST, text: "Call yourself Desk", by: JAY, for: null, to: [MIRA], files: [] },
  };
  type Row = [string, RunEvent];
  const answered: Array<Row> = [
    ["one", asks(MIRA)],
    ["one", step(1)],
  ];
  const next: Row = ["two", asks(MIRA)];
  const before: Row = ["one", note];
  const during: Row = ["two", note];
  expect(askersOf(log(...answered, before, next, ["two", step(4)]), 5)).toEqual([JAY, MIRA]);
  expect(askersOf(log(...answered, next, during, ["two", step(4)]), 5)).toEqual([MIRA, JAY]);
  expect(askersOf(log(...answered, next, during, ["two", step(3)]), 5)).toEqual([MIRA]);
  expect(askersOf(log(...answered, before, ["one", step(3)], next, ["two", step(5)]), 6)).toEqual([
    MIRA,
  ]);
});

it("counts the reason of whoever declined, and not a bare No", () => {
  const declines = (reason: string | null): RunEvent => ({
    kind: "decided",
    content: {
      requestId: REQUEST,
      step: 2,
      call: 1,
      tool: "create_skill",
      by: JAY,
      for: null,
      routineId: null,
      decision: { kind: "decline", reason },
    },
  });
  const after = (reason: string | null) =>
    askersOf(
      log(["one", asks(MIRA)], ["one", step(1)], ["two", declines(reason)], ["two", step(3)]),
      4,
    );
  expect(after("Change your name instead")).toEqual([MIRA, JAY]);
  expect(after(null)).toEqual([MIRA]);
});

it("goes on with what was asked before a card, and hears an answer but not a permission", () => {
  const before = [
    ["one", asks(MIRA)],
    ["one", step(1)],
  ] as Array<[string, RunEvent]>;
  const after = (isAnswer: boolean) =>
    askersOf(log(...before, ["two", decides(JAY, 2, isAnswer)], ["two", step(3)]), 4);
  expect(after(false)).toEqual([MIRA]);
  expect(after(true)).toEqual([MIRA, JAY]);
});

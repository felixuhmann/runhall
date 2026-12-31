import { expect, it } from "vite-plus/test";
import type { Placed } from "../runs/compaction.text.ts";
import { toMessages } from "../runs/history.rules.ts";
import type { RunEvent } from "../runs/history.rules.ts";
import { withNote } from "./notes.text.ts";

const words = (content: string, position: number): Placed => ({ role: "user", content, position });

it("puts the note before the words that began the run, wherever a summary left them", () => {
  const messages: Array<Placed> = [
    words("Earlier", 1),
    words("Now", 4),
    words("Summary", 9),
    { role: "assistant", content: "Working", position: 7 },
  ];
  const noted = withNote(messages, 4, { person: "Jay", text: "Short answers" });
  expect(noted.map(({ content }) => String(content).split("\n").at(-1))).toEqual([
    "Earlier",
    "Short answers",
    "Now",
    "Summary",
    "Working",
  ]);
  expect(messages).toHaveLength(4);
});

const JAY = "00000000-0000-4000-8000-000000000001";
const used = {
  connectionId: JAY,
  model: "scripted",
  tokens: { input: 20, output: 5 },
  cost: 0,
  milliseconds: 1,
  claim: 1,
};
const search = (query: string): RunEvent => ({
  kind: "step",
  content: {
    ...used,
    instructions: 1,
    note: 1,
    seen: 1_000_000,
    messages: [
      {
        role: "assistant",
        content: [
          { type: "tool-call", toolCallId: query, toolName: "search_pages", input: { query } },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: query,
            toolName: "search_pages",
            output: { type: "text", value: `Found ${query}` },
          },
        ],
      },
    ],
  },
});
const said = {
  id: "m",
  by: JAY,
  for: null,
  routineId: null,
  delegateTo: null,
  files: [],
  skills: [],
};

it.each<[string, RunEvent, string]>([
  [
    "a report",
    {
      kind: "results",
      content: {
        waiting: [],
        done: [
          {
            taskId: JAY,
            title: "Q4",
            agent: JAY,
            state: "complete",
            text: "Costs fell",
            files: [],
          },
        ],
      },
    },
    "summary",
  ],
  ["a message", { kind: "message", content: { ...said, text: "Hurry" } }, "Hurry"],
  ["a note", { kind: "note", content: { ...said, text: "Look, Mira", to: [JAY] } }, "Look, Mira"],
  [
    "a Continue",
    { kind: "continued", content: { ...said, text: null, reason: "worker_lost", claim: 1 } },
    "summary",
  ],
])(
  "puts it before the summary that replaced %s, or before the words left of it",
  (_, first, next) => {
    const events: Array<RunEvent> = [
      {
        kind: "question",
        content: {
          text: "Earlier",
          by: JAY,
          for: null,
          routineId: null,
          delegateTo: null,
          files: [],
          skills: [],
        },
      },
      first,
      search("one"),
      search("two"),
      { kind: "message", content: { ...said, text: "Later" } },
      search("three"),
      { kind: "summary", content: { ...used, text: "It searched", upTo: 4 } },
    ];
    const rows = events.map((event, index) => ({ event, position: index + 1 }));
    const history = toMessages(rows);
    const noted = withNote(history, 2, { person: "Jay", text: "Short answers" });
    const at = noted.findIndex(({ content }) => String(content).endsWith("Short answers"));
    expect(noted.toSpliced(at, 1)).toEqual(history);
    expect(String(noted[at + 1]?.content)).toContain(next);
    expect(String(noted[at - 1]?.content)).toBe("Earlier");
  },
);

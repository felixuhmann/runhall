import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";
import { changeBy, lookupOf, resultOf } from "./results.text.ts";

const issue = { number: 12, key: "FOR-12", title: "Late [again]" };
const described = {
  ...issue,
  status: "todo",
  priority: "none",
  assignee: null,
  agent: null,
  due: null,
  labels: [],
  project: null,
  milestone: null,
  deal: null,
  customer: null,
};

const signed = { by: "Ana", at: "2027-01-05T09:00:00.000Z" };
const opened = {
  ...described,
  parent: null,
  subIssues: { done: 0, of: 0, issues: [] },
  relations: [],
  createdBy: "Ana",
  lastEdit: signed,
  text: "Send it.",
  comments: [
    { ...signed, id: "1", text: "Is it paid?" },
    { ...signed, id: "2", by: "Desk [1]", text: "Not yet.", replyTo: "1" },
  ],
};

const search = (output?: unknown) =>
  lookupOf({ toolName: "find_issues", input: { words: " late " } }, output);
const open = (output?: unknown) =>
  lookupOf({ toolName: "read_issue", input: { issue: "12" } }, output);

describe("a call about issues", () => {
  it("says what it looks for before it knows what it finds", () => {
    const found = { kind: "issues", query: "late", filter: [] };
    expect(search()).toEqual({ ...found, found: null });
    expect(search({ total: 21, issues: [described] })).toEqual({ ...found, found: 21 });
    expect(search("This contains characters that cannot be saved.")).toEqual({
      ...found,
      found: null,
    });
    const filter = {
      status: ["in_review"],
      priority: ["urgent"],
      assignee: ["ME", "Ana", "none"],
      agent: ["Cleo", "none"],
      label: [" Late", "none"],
      due: ["week"],
    };
    const asked = lookupOf({ toolName: "find_issues", input: { ...filter, order: "due" } });
    expect(asked).toEqual({
      kind: "issues",
      query: null,
      filter: [
        "In review",
        "Urgent",
        "Me",
        "Ana",
        "No assignee",
        "Cleo",
        "No agent",
        "Late",
        "No label",
        "Due this week",
      ],
      found: null,
    });
    const app = "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a";
    const inApp = (output?: unknown) =>
      lookupOf({ toolName: "find_issues", input: { project: [app, "none"] } }, output);
    expect(inApp()).toMatchObject({ filter: ["A project", "No project"] });
    expect(inApp({ total: 1, issues: [{ ...described, project: "App" }] })).toMatchObject({
      filter: ["App", "No project"],
    });
    const ofNorthstar = (output?: unknown) =>
      lookupOf({ toolName: "find_issues", input: { customer: [app, "none"] } }, output);
    expect(ofNorthstar()).toMatchObject({ filter: ["A customer", "No customer"] });
    expect(
      ofNorthstar({ total: 1, issues: [{ ...described, customer: "Northstar" }] }),
    ).toMatchObject({ filter: ["Northstar", "No customer"] });
    expect(open()).toEqual({ kind: "issue", issue: null, isDone: false });
    expect(open(opened)).toEqual({
      kind: "issue",
      issue,
      isDone: true,
    });
    expect(open("There is no issue FOR-12.")).toEqual({ kind: "issue", issue: null, isDone: true });
  });

  it("shows people what it found, with a link to each", () => {
    const issues = [{ ...described, found: "The bank\nwaits." }, described];
    expect(resultOf({ total: 2, issues })).toBe(
      "- [FOR-12 Late \\[again\\]](issue:12) The bank waits.\n- [FOR-12 Late \\[again\\]](issue:12) ",
    );
    expect(resultOf({ total: 0, issues: [] })).toBe("It found no issues.");
    expect(resultOf({ total: 21, issues: [described] })).toBe(
      "- [FOR-12 Late \\[again\\]](issue:12) \n\nThe first 1 of 21 issues.",
    );
    expect(resultOf(opened)).toBe(
      "Send it.\n\n**Ana**\n\nIs it paid?\n\n**Desk \\[1\\]**\n\nNot yet.",
    );
  });

  it("says what was saved, or why nothing was", () => {
    const text = "Changed FOR-12: status To do → Done.";
    expect(changeBy({ tool: "change_issue", output: { text, issue } })).toEqual({
      kind: "issue",
      did: "changed",
      text,
      issue,
    });
    expect(changeBy({ tool: "comment_on_issue", output: { text, issue } })).toMatchObject({
      did: "commented",
    });
    expect(changeBy({ tool: "create_issue", output: "Enter a title." })).toEqual({
      kind: "issue",
      did: "created",
      text: "Enter a title.",
      issue: null,
    });
  });
});

it("says of copied history who wrote it, and that it was", () => {
  const history = "Copied from a private thread. It was not said here.";
  const place = { status: "idle", place: "active" };
  const at = "2026-12-01T09:00:00.000Z";
  const found = { position: 1, text: "Change it", by: 'Agent "Desk"', history };
  const thread = { ...place, id: "1", title: "Plan", agent: { id: "2", name: "Research" } };
  const threads = [{ ...thread, lastActivity: at, found }];
  expect(resultOf({ threads })).toBe('- **Plan** · Research: Agent "Desk", copied: Change it');
  const messages = [
    { position: 2, by: "Jay", at, text: "Thanks" },
    { ...found, at },
  ];
  expect(resultOf({ ...place, thread: { id: "1", title: "Plan", agentId: "2" }, messages })).toBe(
    `**Jay**\n\nThanks\n\n**Agent "Desk"**\n\n_${history}_\n\nChange it`,
  );
});

const searchFor = (output?: object) =>
  lookupOf({ toolName: "search_pages", input: { query: "fee" } }, output);

it("shows and counts what a search found, in Sales and among routines too", () => {
  const [deal, company, routine] = [randomUUID(), randomUUID(), randomUUID()];
  const pages = [{ id: "1", title: "Prices", snippet: "€100" }];
  const sales = [
    { kind: "deal", id: deal, name: "Portal", company: "Northstar", snippet: "The fee\nis high." },
    { kind: "company", id: company, name: "Northstar", company: null, snippet: "" },
  ];
  const routines = [{ id: routine, name: "Dunning", agent: "Cleo", snippet: "Ask for the fee." }];
  const all = { pages, sales, routines };
  expect(resultOf(all)).toBe(
    `- [Prices](page:1) €100\n- [Portal · Northstar](deal:${deal}) The fee is high.\n- [Northstar](company:${company}) \n- [Dunning · Cleo](routine:${routine}) Ask for the fee.`,
  );
  expect(resultOf({ pages: [], sales: [], routines: [] })).toBe("It found nothing.");
  expect(searchFor()).toEqual({
    kind: "search",
    query: "fee",
    found: null,
    inSales: 0,
    inRoutines: 0,
  });
  expect(searchFor(all)).toEqual({
    kind: "search",
    query: "fee",
    found: 1,
    inSales: 2,
    inRoutines: 1,
  });
});

import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { arrange, endpoints, flat, noFilter, todayIn } from "@company/shared";
import type {
  AgentAccess,
  ChangeIssueInput,
  CreateIssueInput,
  Issue,
  IssueFilter,
  IssueOrder,
  IssuePriority,
  IssueStatus,
  RelationSide,
} from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { allow, onlyCard } from "./cards.ts";
import {
  addComment,
  addIssue,
  db,
  found,
  join,
  person,
  pickModel,
  read,
  stored,
  untilBlocked,
  untilRun,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

let mira: Person;
let jay: Person;
let sam: Person;

beforeAll(async () => {
  [mira, jay, sam] = await Promise.all([person("Mira"), person("Jay Park"), person("Sam")]);
});

interface Call {
  name: string;
  input: object;
}
const find = (words?: string, filter: object = {}): Call => ({
  name: "find_issues",
  input: { words, ...filter },
});
const open = (issue: string, olderComments?: number): Call => ({
  name: "read_issue",
  input: { issue, olderComments },
});
const create = (input: object): Call => ({ name: "create_issue", input });
const change = (issue: string, input: object): Call => ({
  name: "change_issue",
  input: { issue, ...input },
});

const relate = (issue: string, side: RelationSide, other: string, on = true): Call =>
  change(issue, { relation: { side, issue: other, on } });

const comment = (issue: string, input: object): Call => ({
  name: "comment_on_issue",
  input: { issue, ...input },
});

const addLabel = async (workspaceId: string, name: string) =>
  (await mira.ask(endpoints.createLabel, { workspaceId }, { id: randomUUID(), name })).id;
/** The numbers of the issues in a list that a tool gave. */
const numbersIn = (list: string) =>
  [...list.matchAll(/\(issue:(\d+)\)/gu)].map(([, it]) => Number(it));

const sorted = (numbers: Array<number>) => numbers.toSorted((one, other) => one - other);

/** Mira made the agent. Its model makes the calls that a message lists, step by step. */
async function team(access: AgentAccess = { kind: "public", reads: [], edits: [] }) {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  await join(mira, workspaceId, sam);
  await mira.ask(
    endpoints.editWorkspace,
    { workspaceId },
    { name: "Forma", timeZone: "Europe/Vienna", issuePrefix: "FOR" },
  );
  const agentId = randomUUID();
  await mira.ask(
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      skillIds: [],
      name: "Desk",
      face: "🧾",
      instructions: "Answer.",
      model: await pickModel(mira, workspaceId, "follows"),
      access,
    },
  );
  const start = async (shared: boolean, ...steps: Array<Array<Call>>) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await mira.ask(endpoints.ask, target, {
      files: [],
      skills: [],
      agentId,
      shared,
      question: `Work Calls: ${JSON.stringify(steps)}`,
    });
    await untilRun(mira, target, "complete");
    return target;
  };
  return { workspaceId, agentId, start };
}

/** What a person would read of each call. */
async function results(target: Target) {
  const { events } = await read(mira, target);
  const all = await Promise.all(
    events
      .filter(({ kind }) => kind === "step" || kind === "result")
      .map(({ position }) =>
        mira.ask(endpoints.stepResults, { ...target, position: String(position) }, null),
      ),
  );
  return all.flatMap((it) => it.results);
}
const only = async (target: Target) => (await results(target)).join("\n");
const changesIn = async (target: Target) =>
  (await read(mira, target)).events.flatMap((event) =>
    event.kind === "result" ? [event.change] : [],
  );
const lookupsIn = async (target: Target) =>
  (await read(mira, target)).events.flatMap((event) =>
    event.kind === "step" ? event.lookups : [],
  );

const issueNow = (who: Person, workspaceId: string, number: number): Promise<Issue> =>
  who.ask(endpoints.issue, { workspaceId, number: String(number) }, null);
const commentsOf = ({ activity }: Issue) => activity.filter((line) => line.kind === "comment");
type Turn = () => Promise<string | object | null>;
/** Lets all of them wait for the only issue, in this order, and then go. */
async function inTurn(workspaceId: string, turns: Array<Turn>) {
  const { waiting } = await inScope(db, { userId: mira.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`
      SELECT 1 FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid FOR UPDATE`;
    const all: Array<ReturnType<Turn>> = [];
    for (const turn of turns) {
      all.push(turn());
      await vi.waitFor(() => untilBlocked(tx, all.length), { timeout: 20_000 });
    }
    return { waiting: Promise.all(all) };
  });
  await waiting;
}
/** What an issue says about others now, such as `blocks 3`. */
const relationsOf = ({ relations }: Issue) =>
  relations.map(({ side, issue }) => `${side} ${issue.number}`);
const kindsOf = ({ activity }: Issue) => activity.map(({ kind }) => kind);

const originalAt = (other: number, added: boolean, status: IssueStatus): ChangeIssueInput => ({
  property: "relation",
  side: "duplicate_of",
  other,
  added,
  status,
});

describe.concurrent("tools for issues", () => {
  it("find an issue by its words and its key, or the newest ones", async () => {
    const { workspaceId, start } = await team();
    await addIssue(mira, workspaceId, { title: "Checkout is late", body: "The bank waits." });
    await addIssue(mira, workspaceId, { title: "New logo", assigneeId: jay.id });
    const target = await start(true, [
      find("checkout"),
      find("#2"),
      find(" "),
      find("zeppelin"),
      find("check\u0007out"),
    ]);
    await expect(results(target)).resolves.toEqual([
      "- [FOR-1 Checkout is late](issue:1) The bank waits.",
      "- [FOR-2 New logo](issue:2) Send it.",
      expect.stringMatching(/^- \[FOR-2 New logo\].*\n- \[FOR-1 Checkout is late\]/u),
      "It found no issues.",
      "This contains characters that cannot be saved.",
    ]);
    await expect(lookupsIn(target)).resolves.toEqual([
      { kind: "issues", query: "checkout", filter: [], found: 1 },
      { kind: "issues", query: "#2", filter: [], found: 1 },
      { kind: "issues", query: null, filter: [], found: 2 },
      { kind: "issues", query: "zeppelin", filter: [], found: 0 },
      { kind: "issues", query: "check\u0007out", filter: [], found: null },
    ]);
  });

  it("find the issues that a person finds with the same filter, in the same order", async () => {
    const { workspaceId, start } = await team({ kind: "private" });
    const kim = await person("Kim");
    await join(mira, workspaceId, kim);
    const [bug, late] = [await addLabel(workspaceId, "Bug"), await addLabel(workspaceId, "Late")];
    const today = todayIn("Europe/Vienna", new Date());
    const issues: Array<Partial<CreateIssueInput>> = [
      { priority: "urgent", labelIds: [bug] },
      { priority: "urgent", assigneeId: mira.id, status: "in_progress", dueOn: today },
      { priority: "low", assigneeId: jay.id, dueOn: "2026-01-05", labelIds: [bug, late] },
      { priority: "high", assigneeId: kim.id, status: "done", dueOn: "2026-01-05" },
      { priority: "urgent", status: "done", labelIds: [late] },
      { assigneeId: sam.id, status: "backlog", dueOn: "2099-01-05" },
      { priority: "medium", assigneeId: mira.id, status: "in_review", labelIds: [late] },
    ];
    for (const issue of issues) {
      await addIssue(mira, workspaceId, issue);
    }
    await mira.ask(endpoints.trashIssue, { workspaceId, number: "6" }, null);
    // Kim keeps the closed issue.
    await mira.ask(endpoints.removeMember, { workspaceId, userId: kim.id }, null);
    const asked: Array<[object, Partial<IssueFilter>, IssueOrder?]> = [
      [{}, {}],
      [
        { priority: ["urgent"], assignee: ["none"] },
        { priority: ["urgent"], assignee: ["none"] },
      ],
      [{ status: ["todo", "in_review"] }, { status: ["todo", "in_review"] }, "priority"],
      [{ assignee: ["me"] }, { assignee: ["me"] }, "due"],
      [{ assignee: ["Jay", "mira"] }, { assignee: [jay.id, mira.id] }],
      [{ assignee: ["Kim"] }, { assignee: [kim.id] }],
      [{ label: ["bug"] }, { label: [bug] }, "manual"],
      [{ label: ["none", " LATE "] }, { label: ["none", late] }, "priority"],
      [{ due: ["overdue"] }, { due: ["overdue"] }],
      [{ due: ["week", "none"] }, { due: ["week", "none"] }, "due"],
    ];
    const target = await start(
      false,
      asked.map(([filter, , order]) => find(undefined, { ...filter, order })),
    );
    const { issues: all } = await mira.ask(endpoints.issues, { workspaceId }, { since: null });
    const lists = asked.map(([, filter, order = "newest"]) => {
      const filters = [{ ...noFilter, ...filter }];
      const looker = { me: mira.id, today, projects: new Map(), deals: new Map() };
      const shown = arrange(
        all,
        { filters, order, group: "status", layout: "list" },
        looker,
        new Map(),
      );
      return flat(shown).map(({ number }) => number);
    });
    const found = (await results(target)).map(numbersIn);
    expect(found.map(sorted)).toEqual(lists.map(sorted));
    // Within one status, a list has the order that the tool gives.
    const inStatus = (numbers: Array<number>) =>
      ["todo", "in_progress", "in_review", "done"].map((status) =>
        numbers.filter((number) => all.find((it) => it.number === number)?.status === status),
      );
    expect(found.map(inStatus)).toEqual(lists.map(inStatus));
    expect(found.map(({ length }) => length)).toEqual([6, 2, 3, 2, 3, 1, 2, 5, 1, 4]);
  });

  it("filter before the limit, with words and without, and say how many there are", async () => {
    const { workspaceId, start } = await team();
    await addIssue(mira, workspaceId, { priority: "urgent", dueOn: "2027-01-05" });
    await addIssue(mira, workspaceId, { priority: "urgent", dueOn: "2027-01-04" });
    for (let count = 0; count < 21; count += 1) {
      await addIssue(mira, workspaceId);
    }
    const urgent = { priority: ["urgent"] };
    const target = await start(true, [
      find(undefined, urgent),
      find("invoice", urgent),
      find("invoice", { ...urgent, order: "due" }),
      find("invoice", { ...urgent, order: "newest" }),
      find("FOR-1", urgent),
      find("FOR-3", urgent),
      find("zeppelin", urgent),
      find("invoice", { status: ["done"] }),
      find("invoice"),
      find(),
    ]);
    const found = await results(target);
    expect(found.slice(0, 8).map(numbersIn)).toEqual([
      [2, 1],
      expect.toSatisfy((it: Array<number>) => sorted(it).join() === "1,2"),
      [2, 1],
      [2, 1],
      [1],
      [],
      [],
      [],
    ]);
    for (const list of found.slice(8)) {
      expect(numbersIn(list)).toHaveLength(20);
      expect(list).toContain("The first 20 of 23 issues.");
    }
    const totals = (await lookupsIn(target)).map((it) => it.kind === "issues" && it.found);
    expect(totals).toEqual([2, 2, 2, 2, 1, 0, 0, 0, 23, 23]);
  });

  it("know who “me” is only where they work for one person", async () => {
    const { workspaceId, start } = await team();
    await addIssue(mira, workspaceId, { assigneeId: mira.id });
    await addIssue(mira, workspaceId, { assigneeId: jay.id });
    const mine = [find(undefined, { assignee: ["me"] })];
    await expect(only(await start(false, mine))).resolves.toBe("- [FOR-1 Invoice](issue:1) ");
    const shared = await start(true, mine);
    await expect(only(shared)).resolves.toBe(
      "Several people can write in this thread, so “me” is nobody. Give a name.",
    );
  });

  it("put labels on and take them off by name, and never make one", async () => {
    const { workspaceId, start } = await team();
    const without = await start(true, [create({ title: "Offer", labels: ["Bug"] })]);
    await expect(only(without)).resolves.toBe(
      "There is no label called “Bug”. There are no labels. create_label makes a new one. Nothing was saved.",
    );
    for (const name of ["Bug", "Late", "Paid"]) {
      await addLabel(workspaceId, name);
    }
    const unknown =
      "There is no label called “Bugs”. The labels are Bug, Late, and Paid. create_label makes a new one.";
    const target = await start(
      true,
      [create({ title: "Offer", labels: [" bug", "BUG", "late"] })],
      [
        create({ title: "Lost", labels: ["Bugs"] }),
        change("1", { status: "done", addLabels: ["Paid", "Bugs"] }),
        change("1", { status: "done", removeLabels: ["Bugs"] }),
        find(undefined, { label: ["Bugs"] }),
        change("1", { addLabels: ["Late"], removeLabels: ["Paid"] }),
        change("1", { addLabels: ["Paid"], removeLabels: ["Bug", "Paid"] }),
      ],
      [change("1", { removeLabels: ["Late", "Paid"] })],
      [open("1")],
    );
    await expect(results(target)).resolves.toEqual([
      "Created FOR-1 “Offer”.",
      // Looking comes before saving.
      unknown,
      ...Array.from({ length: 3 }, () => `${unknown} Nothing was saved.`),
      "FOR-1 is already so. Nothing was changed.",
      "Changed FOR-1: labels Bug, Late → Late, Paid.",
      "Changed FOR-1: labels Late, Paid → No label.",
      "",
    ]);
    const { labels, labelIds, activity } = await issueNow(mira, workspaceId, 1);
    expect(labels.map(({ name }) => name)).toEqual(["Bug", "Late", "Paid"]);
    expect(labelIds).toEqual([]);
    expect(
      activity.flatMap((it) =>
        it.kind === "label" ? [[it.by.name, it.added, it.label.name].join(" ")] : [],
      ),
    ).toEqual(["Desk false Bug", "Desk true Paid", "Desk false Late", "Desk false Paid"]);
    const log = JSON.stringify((await stored(workspaceId)).log);
    expect(log).toContain('"labels":[]');
  });

  it(
    "put no label on that someone deletes or renames meanwhile",
    { timeout: 120_000 },
    async () => {
      const { workspaceId, agentId, start } = await team();
      await addIssue(mira, workspaceId);
      const lines = async () =>
        (await issueNow(mira, workspaceId, 1)).activity.flatMap((it) =>
          it.kind === "label" ? [[it.by.name, it.added, it.label.name].join(" ")] : [],
        );
      // The tool is first and waits for the issue, and deleting waits for the tool.
      const bug = await addLabel(workspaceId, "Bug");
      await inTurn(workspaceId, [
        () => start(true, [change("1", { addLabels: ["Bug"] })]),
        () => jay.ask(endpoints.deleteLabel, { workspaceId, labelId: bug }, null),
      ]);
      await expect(lines()).resolves.toEqual(["Desk true Bug", "Jay Park false Bug"]);
      await expect(issueNow(mira, workspaceId, 1)).resolves.toMatchObject({ labelIds: [] });

      // Here the card is open while the label gets another name or goes.
      const rule = { rule: "ask", base: "on" } as const;
      await mira.ask(endpoints.setAgentTool, { workspaceId, agentId, tool: "change_issue" }, rule);
      const late = { workspaceId, labelId: await addLabel(workspaceId, "Late") };
      const turns = [
        ["Late", () => jay.ask(endpoints.renameLabel, late, { name: "Overdue" })],
        ["Overdue", () => jay.ask(endpoints.deleteLabel, late, null)],
      ] as const;
      for (const [name, meanwhile] of turns) {
        const asked = await start(true, [change("1", { addLabels: [name] })]);
        const card = await onlyCard(asked, mira);
        await expect(
          jay.ask(endpoints.requestContent, { workspaceId, requestId: card.id }, null),
        ).resolves.toMatchObject({ fields: [{ name: "Labels", value: `No label → ${name}` }] });
        await meanwhile();
        await allow(mira, asked, card);
        await untilRun(mira, asked, "complete");
      }
      await expect(lines()).resolves.toHaveLength(2);
      await expect(issueNow(mira, workspaceId, 1)).resolves.toMatchObject({ labelIds: [] });
    },
  );

  it("save nothing when another label has the name by the time someone allows it", async () => {
    const { workspaceId, agentId, start } = await team();
    await addIssue(mira, workspaceId);
    for (const [tool, call] of [
      ["change_issue", change("1", { addLabels: ["Late"], priority: "high" })],
      ["create_issue", create({ title: "Offer", labels: ["Late"] })],
    ] as const) {
      await mira.ask(
        endpoints.setAgentTool,
        { workspaceId, agentId, tool },
        { rule: "ask", base: "on" },
      );
      const labelId = await addLabel(workspaceId, "Late");
      const asked = await start(true, [call]);
      const card = await onlyCard(asked, mira);
      await jay.ask(endpoints.renameLabel, { workspaceId, labelId }, { name: `Old ${tool}` });
      const other = await addLabel(workspaceId, "Late");
      await allow(mira, asked, card);
      await untilRun(mira, asked, "complete");
      await jay.ask(endpoints.deleteLabel, { workspaceId, labelId: other }, null);
    }
    const { issues } = await mira.ask(endpoints.issues, { workspaceId }, { since: null });
    expect(issues).toMatchObject([{ number: 1, priority: "none", labelIds: [] }]);
  });

  it("read an issue by any spelling of its key, and say why there is none", async () => {
    const { workspaceId, start } = await team();
    await addIssue(jay, workspaceId, {
      title: "Checkout is late",
      body: "The bank waits.",
      priority: "high",
      dueOn: "2027-01-05",
    });
    await addIssue(mira, workspaceId);
    await mira.ask(endpoints.trashIssue, { workspaceId, number: "2" }, null);
    const names = ["FOR-1", " for-1", "#1", "1"];
    const missing = ["for-2", "99"];
    const unknown = ["ENG-1", "Q3-2027", "Checkout", ""];
    const target = await start(
      true,
      [...names, ...missing, ...unknown].map((name) => open(name)),
    );
    await expect(results(target)).resolves.toEqual([
      ...names.map(() => "The bank waits."),
      "There is no issue FOR-2. It may be in Trash.",
      "There is no issue FOR-99. It may be in Trash.",
      ...unknown.map(
        (name) => `“${name}” is not a key. Name the issue like FOR-12, or look with find_issues.`,
      ),
    ]);
    const log = JSON.stringify((await stored(workspaceId)).log);
    for (const part of [`"createdBy":"Jay Park"`, `"priority":"high"`, `"due":"2027-01-05"`]) {
      expect(log).toContain(part);
    }
  });

  it("create and change an issue as the agent, and lead to the thread only for those who can open it", async () => {
    const { workspaceId, agentId, start } = await team({ kind: "private" });
    const target = await start(
      false,
      [create({ title: "Send the invoice", assignee: "jay park", due: "2027-01-05" })],
      [
        change("for-1", {
          status: "in_review",
          priority: "high",
          assignee: null,
          edits: [{ old: "", new: "Ask the bank." }],
        }),
      ],
      [change("1", { title: "Send the invoice", status: "in_review" })],
    );
    const issue = await issueNow(mira, workspaceId, 1);
    expect(issue).toMatchObject({
      title: "Send the invoice",
      body: "Ask the bank.",
      status: "in_review",
      priority: "high",
      assignee: null,
      dueOn: "2027-01-05",
      lastEdit: { by: { name: "Desk", face: "🧾" } },
    });
    expect(kindsOf(issue).toSorted()).toEqual([
      "assignee",
      "assignee",
      "created",
      "priority",
      "status",
      "text",
    ]);
    const thread = { agentId, conversationId: target.conversationId };
    expect(issue.activity.map((line) => line.thread)).toEqual(issue.activity.map(() => thread));
    const forSam = await issueNow(sam, workspaceId, 1);
    expect(forSam.activity.map((line) => [line.by.name, line.thread])).toEqual(
      issue.activity.map(() => ["Desk", null]),
    );
    const name = { number: 1, key: "FOR-1", title: "Send the invoice" };
    await expect(changesIn(target)).resolves.toEqual([
      { kind: "issue", did: "created", text: "Created FOR-1 “Send the invoice”.", issue: name },
      {
        kind: "issue",
        did: "changed",
        text: "Changed FOR-1: status To do → In review, priority No priority → High, assignee Jay Park → No assignee, description.",
        issue: name,
      },
      {
        kind: "issue",
        did: "changed",
        text: "FOR-1 is already so. Nothing was changed.",
        issue: null,
      },
    ]);
  });

  it("tell people of an assignment and of closing, as when a person does it", async () => {
    const { workspaceId, start } = await team();
    await start(
      true,
      [create({ title: "Offer", assignee: "jay" })],
      [change("1", { status: "done", assignee: "sam" })],
    );
    const newsFor = async (who: Person) =>
      (await who.ask(endpoints.inbox, { workspaceId }, null)).issues.flatMap(({ items }) =>
        items.map(({ kind, by }) => `${by.name} ${kind}`),
      );
    await expect(newsFor(jay)).resolves.toEqual(["Desk closed", "Desk assigned"]);
    await expect(newsFor(sam)).resolves.toEqual(["Desk assigned"]);
  });

  it("keep the texts of two runs of one agent as two versions", async () => {
    const { workspaceId, start } = await team();
    await start(true, [create({ title: "Invoice", description: "One." })]);
    await start(true, [change("1", { edits: [{ old: "One", new: "Two" }] })]);
    expect(kindsOf(await issueNow(mira, workspaceId, 1))).toEqual(["created", "text"]);
  });

  it("save nothing of a call when one thing in it is wrong", async () => {
    const { workspaceId, start } = await team();
    await addIssue(mira, workspaceId, { assigneeId: jay.id });
    const status = { status: "done", priority: "high" };
    const wrong: Array<[object, string]> = [
      [
        { ...status, assignee: "Kim" },
        "There is no member called “Kim”. The members are Mira, Jay Park, and Sam. Nothing was saved.",
      ],
      [
        { ...status, assignee: "" },
        "There is no member called “”. The members are Mira, Jay Park, and Sam. Nothing was saved.",
      ],
      [{ ...status, due: "soon" }, "due must be a day such as 2027-01-05. Nothing was saved."],
      [{ ...status, title: " " }, "Enter a title. Nothing was saved."],
      [
        { ...status, edits: [{ old: "Sent", new: "Paid" }] },
        "The old text of edit 1 is not in the issue, which may have changed since you read it. An old text has to be exact, with its quotes, dashes and spaces. Read the issue again. Nothing was saved.",
      ],
      [{}, "FOR-1 is already so. Nothing was changed."],
    ];
    const target = await start(true, [
      ...wrong.map(([input]) => change("FOR-1", input)),
      change("FOR-9", status),
      create({ title: "Offer", assignee: "Kim" }),
      create({ title: "Offer", due: "2027-02-30" }),
    ]);
    const said = (await changesIn(target)).map((it) => it?.kind === "issue" && it.text);
    expect(said.slice(0, wrong.length + 1)).toEqual([
      ...wrong.map(([, sentence]) => sentence),
      "There is no issue FOR-9. It may be in Trash. Nothing was saved.",
    ]);
    const issue = await issueNow(mira, workspaceId, 1);
    expect(issue).toMatchObject({
      title: "Invoice",
      status: "todo",
      priority: "none",
      assignee: { name: "Jay Park" },
    });
    expect(kindsOf(issue)).toEqual(["created", "assignee"]);
    const { issues } = await mira.ask(endpoints.issues, { workspaceId }, { since: null });
    expect(issues).toHaveLength(1);
  });

  it("read the newest 30 comments with their replies, and the older ones when asked", async () => {
    const { workspaceId, start } = await team();
    const { number } = await addIssue(mira, workspaceId);
    const here = { workspaceId, number };
    const first = await addComment(jay, here, "Comment 1");
    const gone = await addComment(mira, here, "Wrong");
    await mira.ask(
      endpoints.deleteComment,
      { ...here, number: String(number), commentId: gone },
      null,
    );
    for (let index = 2; index <= 31; index += 1) {
      await addComment(mira, here, `Comment ${index}`);
    }
    await addComment(sam, here, `Yes, <person:${jay.id}>.`, first);
    const target = await start(true, [open("1"), open("1", 2)]);
    const [newest = "", older = ""] = await results(target);
    expect(newest.split("\n\n").filter((it) => it.startsWith("Comment"))).toEqual(
      Array.from({ length: 29 }, (_, index) => `Comment ${index + 3}`),
    );
    expect(newest).toMatch(/\*\*Sam\*\*\n\nYes, @Jay Park\.$/u);
    expect(older).toBe("Send it.\n\n**Jay Park**\n\nComment 1\n\n**Mira**\n\nComment 2");
    const log = JSON.stringify((await stored(workspaceId)).log);
    expect(log).toContain("Older comments that are not here: 2. Read them with olderComments: 2.");
    expect(log).toContain(`"replyTo":"${first}"`);
    const [asked] = (await issueNow(mira, workspaceId, 1)).activity.slice(1);
    expect(log).toContain(`"at":"${asked?.at}","by":"Jay Park","id":"${first}"`);
    expect(log).not.toContain("Wrong");
  });

  it("read only as many comments at a time as fit into one part", async () => {
    const { workspaceId, start } = await team();
    const { number } = await addIssue(mira, workspaceId);
    for (const name of ["one", "two", "three", "four"]) {
      await addComment(mira, { workspaceId, number }, name + " x".repeat(4500));
    }
    const target = await start(true, [open("1"), open("1", 2)]);
    const named = (await results(target)).map((it) => it.match(/\b(?:one|two|three|four)\b/gu));
    expect(named).toEqual([
      ["three", "four"],
      ["one", "two"],
    ]);
  });

  it("comment as the agent, answer a comment and tell whom it names", async () => {
    const { workspaceId, agentId, start } = await team({ kind: "private" });
    const { number } = await addIssue(mira, workspaceId);
    const here = { workspaceId, number };
    const asked = await addComment(sam, here, "Is it paid?");
    const reply = await addComment(mira, here, "I ask the desk.", asked);
    const target = await start(false, [
      comment("for-1", { text: "The bank **waits**, @jay. Write to desk@forma.example or @kim." }),
      comment("1", { text: "Not yet, @Sam.", replyTo: reply }),
    ]);
    const issue = await issueNow(mira, workspaceId, 1);
    const [question, own] = commentsOf(issue);
    const thread = { agentId, conversationId: target.conversationId };
    expect(question?.replies.map(({ by, body, thread }) => [by.name, body, thread])).toEqual([
      ["Mira", "I ask the desk.", null],
      ["Desk", `Not yet, <person:${sam.id}>.`, thread],
    ]);
    expect(own).toMatchObject({
      by: { name: "Desk", face: "🧾" },
      body: `The bank **waits**, <person:${jay.id}>. Write to desk@forma.example or @kim.`,
      thread,
    });
    // Sam cannot open the thread, and so does not learn that there is one.
    const [, forSam] = commentsOf(await issueNow(sam, workspaceId, 1));
    expect(forSam).toMatchObject({ by: { name: "Desk" }, thread: null });
    const newsFor = async (who: Person) =>
      (await who.ask(endpoints.inbox, { workspaceId }, null)).issues.flatMap(({ items }) =>
        items.map((it) => it.kind === "comment" && [it.by.name, it.isMention]),
      );
    // Whoever is named follows the issue from then on.
    await expect(newsFor(jay)).resolves.toEqual([
      ["Desk", false],
      ["Desk", true],
    ]);
    await expect(newsFor(sam)).resolves.toEqual([
      ["Desk", true],
      ["Desk", false],
      ["Mira", false],
    ]);
    const name = { number: 1, key: "FOR-1", title: "Invoice" };
    await expect(changesIn(target)).resolves.toEqual([
      {
        kind: "issue",
        did: "commented",
        text: "Commented on FOR-1 and mentioned Jay Park.",
        issue: name,
      },
      {
        kind: "issue",
        did: "commented",
        text: "Commented on FOR-1 and mentioned Sam.",
        issue: name,
      },
    ]);
  });

  it("save no comment that is empty, answers nothing or names nobody for sure", async () => {
    const { workspaceId, start } = await team();
    await join(mira, workspaceId, await person("Jay Fox"));
    const { number } = await addIssue(mira, workspaceId);
    const gone = await addComment(mira, { workspaceId, number }, "Wrong");
    await mira.ask(
      endpoints.deleteComment,
      { workspaceId, number: String(number), commentId: gone },
      null,
    );
    const noComment = "The comment in replyTo is not there. Read the issue again.";
    const wrong: Array<[Call, string]> = [
      [comment("1", { text: " " }), "Write a comment."],
      [comment("1", { text: "Yes.", replyTo: "the first" }), noComment],
      [comment("1", { text: "Yes.", replyTo: gone }), noComment],
      [
        comment("1", { text: "Ask @Jay." }),
        "Several members are called “Jay”. Write the full name, or leave out the @.",
      ],
      [
        comment("1", { text: `Ask <person:${randomUUID()}>.` }),
        "Name people with @ and their name, not with an ID.",
      ],
      [comment("9", { text: "Yes." }), "There is no issue FOR-9. It may be in Trash."],
    ];
    const target = await start(true, [
      ...wrong.map(([call]) => call),
      comment("1", { text: "Ask @jay fox." }),
    ]);
    const said = (await changesIn(target)).map((it) => it?.kind === "issue" && it.text);
    expect(said).toEqual([
      ...wrong.map(([, why]) => `${why} Nothing was saved.`),
      "Commented on FOR-1 and mentioned Jay Fox.",
    ]);
    expect(commentsOf(await issueNow(mira, workspaceId, 1))).toHaveLength(1);
  });

  it("find and read nothing of an issue in Trash, and save no comment that waited for an answer", async () => {
    const { workspaceId, agentId, start } = await team();
    await mira.ask(
      endpoints.setAgentTool,
      { workspaceId, agentId, tool: "comment_on_issue" },
      { rule: "ask", base: "on" },
    );
    const { number } = await addIssue(mira, workspaceId);
    const asked = await addComment(jay, { workspaceId, number }, "Is the zeppelin paid?");
    const target = await start(true, [comment("1", { text: "Yes, @jay.", replyTo: asked })]);
    const card = await onlyCard(target, mira);
    expect(card.title).toBe("Comment on FOR-1 “Invoice”");
    await expect(
      jay.ask(endpoints.requestContent, { workspaceId, requestId: card.id }, null),
    ).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Answers Jay Park", value: "Is the zeppelin paid?" },
        { name: "Comment", value: "Yes, @Jay Park." },
      ],
    });
    const before = await start(true, [find("zeppelin")]);
    await expect(only(before)).resolves.toBe("- [FOR-1 Invoice](issue:1) Is the zeppelin paid?");
    await jay.ask(endpoints.trashIssue, { workspaceId, number: "1" }, null);
    await allow(mira, target, card);
    await untilRun(mira, target, "complete");
    expect(JSON.stringify((await stored(workspaceId)).log)).toContain(
      "There is no issue FOR-1. It may be in Trash. Nothing was saved.",
    );
    const after = await start(true, [find("zeppelin"), open("1")]);
    await expect(results(after)).resolves.toEqual([
      "It found no issues.",
      "There is no issue FOR-1. It may be in Trash.",
    ]);
    await jay.ask(endpoints.restoreIssue, { workspaceId, number: "1" }, null);
    const [question] = commentsOf(await issueNow(mira, workspaceId, 1));
    expect(question?.replies).toEqual([]);
  });

  it("take turns with two people who comment", { timeout: 60_000 }, async () => {
    const { workspaceId, start } = await team();
    const { number } = await addIssue(mira, workspaceId);
    const here = { workspaceId, number };
    const turns = [
      () => addComment(jay, here, "From Jay"),
      () => start(true, [comment("1", { text: "From the desk, @jay" })]),
      () => addComment(sam, here, `From Sam, <person:${mira.id}>`),
    ];
    for (let round = 1; round <= turns.length; round += 1) {
      await inTurn(workspaceId, [...turns.slice(round), ...turns.slice(0, round)]);
      const { log } = await stored(workspaceId);
      expect(JSON.stringify(log)).not.toContain("deadlock");
      const rows = await inScope(db, { userId: mira.id, workspaceId }, (tx) =>
        tx.issueComment.findMany({ select: { position: true }, orderBy: { position: "asc" } }),
      );
      expect(rows.map(({ position }) => position)).toEqual(
        Array.from({ length: 3 * round }, (_, at) => at + 1),
      );
    }
  });

  it("save no comment when the issue goes to Trash just before", async () => {
    const { workspaceId, start } = await team();
    await addIssue(mira, workspaceId);
    await inTurn(workspaceId, [
      () => jay.ask(endpoints.trashIssue, { workspaceId, number: "1" }, null),
      () => start(true, [comment("1", { text: "Too late." })]),
    ]);
    await jay.ask(endpoints.restoreIssue, { workspaceId, number: "1" }, null);
    expect(commentsOf(await issueNow(mira, workspaceId, 1))).toEqual([]);
  });

  it("do not guess which of two members with one first name is meant", async () => {
    const { workspaceId, start } = await team();
    await join(mira, workspaceId, await person("Jay Fox"));
    await addIssue(mira, workspaceId);
    const target = await start(true, [change("1", { assignee: "jay" })]);
    await expect(only(target)).resolves.toContain("Several members are called “jay”.");
    await expect(issueNow(mira, workspaceId, 1)).resolves.toMatchObject({ assignee: null });
  });

  it("reopen an issue of someone who left with the new assignee, or with nobody", async () => {
    const { workspaceId, start } = await team();
    const kim = await person("Kim");
    await join(mira, workspaceId, kim);
    for (const title of ["One", "Two"]) {
      await addIssue(mira, workspaceId, { title, assigneeId: kim.id, status: "done" });
    }
    await mira.ask(endpoints.removeMember, { workspaceId, userId: kim.id }, null);
    await start(true, [
      change("1", { status: "todo", assignee: "jay" }),
      change("2", { status: "todo" }),
    ]);
    const [one, two] = await Promise.all([
      issueNow(mira, workspaceId, 1),
      issueNow(mira, workspaceId, 2),
    ]);
    expect(one).toMatchObject({ status: "todo", assignee: { name: "Jay Park" } });
    expect(kindsOf(one).toSorted()).toEqual(["assignee", "assignee", "created", "status"]);
    expect(two).toMatchObject({ status: "todo", assignee: null });
    expect(kindsOf(two).toSorted()).toEqual(["assignee", "assignee_left", "created", "status"]);
  });

  it("show a card under Ask that says all of it, and do nothing when that is no longer so", async () => {
    const { workspaceId, agentId, start } = await team();
    const contentOf = (requestId: string) =>
      jay.ask(endpoints.requestContent, { workspaceId, requestId }, null);
    for (const tool of ["create_issue", "change_issue"]) {
      await mira.ask(
        endpoints.setAgentTool,
        { workspaceId, agentId, tool },
        { rule: "ask", base: "on" },
      );
    }
    await addIssue(mira, workspaceId);
    await addLabel(workspaceId, "Bug");
    const asked = await start(true, [
      change("1", { status: "done", edits: [{ old: "Send", new: "Pay" }] }),
    ]);
    const card = await onlyCard(asked, mira);
    expect(card.title).toBe("Change FOR-1 “Invoice”");
    await expect(contentOf(card.id)).resolves.toMatchObject({
      kind: "changes",
      fields: [{ name: "Status", value: "To do → Done" }],
      text: "Description",
      edits: [{ old: "Send", new: "Pay" }],
    });
    const input: ChangeIssueInput = { property: "status", from: "todo", to: "in_review" };
    await jay.ask(endpoints.changeIssue, { workspaceId, number: "1" }, input);
    await allow(mira, asked, card);
    await untilRun(mira, asked, "complete");
    const issue = await issueNow(mira, workspaceId, 1);
    expect(issue).toMatchObject({ status: "in_review", body: "Send it." });

    const offered = await start(true, [
      create({ title: "Offer", assignee: "Sam", labels: ["bug"] }),
    ]);
    const second = await onlyCard(offered, mira);
    expect(second.title).toBe("Create the issue “Offer”");
    await expect(contentOf(second.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Status", value: "To do" },
        { name: "Priority", value: "No priority" },
        { name: "Assignee", value: "Sam" },
        { name: "Due", value: "No day" },
        { name: "Labels", value: "Bug" },
        { name: "Project", value: "No project" },
        { name: "Deal", value: "No deal" },
        { name: "Customer", value: "No customer" },
      ],
    });
    await allow(mira, offered, second);
    await untilRun(mira, offered, "complete");
    await expect(issueNow(mira, workspaceId, 2)).resolves.toMatchObject({
      title: "Offer",
      assignee: { name: "Sam" },
    });
  });

  it("take turns with a person who changes the same property", { timeout: 120_000 }, async () => {
    const { workspaceId, start } = await team();
    await addIssue(mira, workspaceId);
    let from: IssuePriority = "none";
    for (let round = 0; round < 20; round += 1) {
      const isPersonFirst = round % 2 === 0;
      const to: IssuePriority = from === "high" ? "low" : "high";
      const other: IssuePriority = from === "high" ? "medium" : "urgent";
      const input: ChangeIssueInput = { property: "priority", from, to: other };
      const turns = [
        () => jay.call(endpoints.changeIssue, { workspaceId, number: "1" }, input),
        () => start(true, [change("1", { priority: to })]),
      ];
      const before = (await issueNow(mira, workspaceId, 1)).activity.length;
      // Both wait for the issue in this order, and then one for the other.
      const { waiting } = await inScope(db, { userId: mira.id, workspaceId }, async (tx) => {
        await tx.$queryRaw`
          SELECT 1 FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid FOR UPDATE`;
        const all: Array<Promise<unknown>> = [];
        for (const turn of isPersonFirst ? turns : turns.toReversed()) {
          all.push(turn());
          await vi.waitFor(() => untilBlocked(tx, all.length), { timeout: 20_000 });
        }
        return { waiting: Promise.allSettled(all) };
      });
      await waiting;
      const { priority, activity } = await issueNow(mira, workspaceId, 1);
      expect(priority).toBe(to);
      // The agent changes what it finds. A person is told when it is not what they saw.
      expect(activity.slice(before)).toMatchObject(
        isPersonFirst
          ? [
              { by: { name: "Jay Park" }, from, to: other },
              { by: { name: "Desk" }, from: other, to },
            ]
          : [{ by: { name: "Desk" }, from, to }],
      );
      from = to;
    }
  });

  it("give an issue a parent and relations, take them away and read them", async () => {
    const { workspaceId, start } = await team();
    for (const title of ["Shop", "Terms", "Prices", "Shop again"]) {
      await addIssue(mira, workspaceId, { title });
    }
    const target = await start(
      true,
      [create({ title: "Photos", parent: "for-1" }), change("2", { parent: "1", status: "done" })],
      [relate("1", "blocked_by", "3"), relate("4", "duplicate_of", "1")],
      [relate("3", "blocks", "1"), open("1")],
      [change("2", { parent: "5" }), relate("3", "blocks", "1", false)],
      [change("2", { parent: null }), change("4", { status: "todo" })],
    );
    const said = (await changesIn(target)).map((it) => it?.kind === "issue" && it.text);
    expect(said).toEqual([
      "Created FOR-5 “Photos”.",
      "Changed FOR-2: status To do → Done, parent No parent → FOR-1 Shop.",
      "Changed FOR-1: blocked by FOR-3 Prices.",
      "Changed FOR-4: status To do → Duplicate, duplicate of FOR-1 Shop.",
      "FOR-3 is already so. Nothing was changed.",
      "Changed FOR-2: parent FOR-1 Shop → FOR-5 Photos.",
      "Changed FOR-3: no longer blocks FOR-1 Shop.",
      "Changed FOR-2: parent FOR-5 Photos → No parent.",
      "Changed FOR-4: status Duplicate → To do, no longer duplicate of FOR-1 Shop.",
    ]);
    const log = JSON.stringify((await stored(workspaceId)).log);
    for (const part of [
      '"parent":null',
      '"subIssues":{"of":2,"done":1,"issues":[{"key":"FOR-2","title":"Terms","status":"done"},{"key":"FOR-5","title":"Photos","status":"todo"}]}',
      '"relations":[{"key":"FOR-3","side":"blocked_by","title":"Prices","status":"todo"},{"key":"FOR-4","side":"duplicated_by","title":"Shop again","status":"duplicate"}]',
    ]) {
      expect(log).toContain(part);
    }
    const shop = await issueNow(mira, workspaceId, 1);
    expect(relationsOf(shop)).toEqual(["child 5"]);
    const lines = shop.activity.flatMap((it) =>
      it.kind === "relation" ? [[it.by.name, it.added, it.side, it.number].join(" ")] : [],
    );
    expect(lines).toEqual([
      "Desk true child 5",
      "Desk true child 2",
      "Desk true blocked_by 3",
      "Desk true duplicated_by 4",
      "Desk false child 2",
      "Desk false blocked_by 3",
      "Desk false duplicated_by 4",
    ]);
  });

  it("keep a duplicate as it is when the same call comes again, also with another status", async () => {
    const { workspaceId, start } = await team();
    await addIssue(mira, workspaceId, { title: "Shop" });
    await addIssue(mira, workspaceId, { title: "Shop again" });
    const relation = { side: "duplicate_of", issue: "1", on: true };
    const again = change("2", { status: "todo", relation });
    const target = await start(true, [again], [again], [again]);
    const said = (await changesIn(target)).map((it) => it?.kind === "issue" && it.text);
    expect(said).toEqual([
      "Changed FOR-2: status To do → Duplicate, duplicate of FOR-1 Shop.",
      "FOR-2 is already so. Nothing was changed.",
      "FOR-2 is already so. Nothing was changed.",
    ]);
    const [shop, copy] = [
      await issueNow(mira, workspaceId, 1),
      await issueNow(mira, workspaceId, 2),
    ];
    expect(copy.status).toBe("duplicate");
    expect(relationsOf(copy)).toEqual(["duplicate_of 1"]);
    expect(kindsOf(copy)).toEqual(["created", "status", "relation"]);
    expect(kindsOf(shop)).toEqual(["created", "relation"]);
  });

  it("give a new sub-issue the priority of its parent, unless the call names one", async () => {
    const { workspaceId, agentId, start } = await team();
    await addIssue(mira, workspaceId, { title: "Shop", priority: "high" });
    await start(true, [
      create({ title: "Photos", parent: "1" }),
      create({ title: "Prices", parent: "1", priority: "none" }),
      create({ title: "Letter" }),
    ]);
    const { issues } = await stored(workspaceId);
    expect(issues.map(({ priority }) => priority)).toEqual(["high", "high", "none", "none"]);

    await mira.ask(
      endpoints.setAgentTool,
      { workspaceId, agentId, tool: "create_issue" },
      { rule: "ask", base: "on" },
    );
    const asked = await start(true, [create({ title: "Terms", parent: "1" })]);
    const { id: requestId } = await onlyCard(asked, mira);
    const card = await mira.ask(endpoints.requestContent, { workspaceId, requestId }, null);
    expect(card).toMatchObject({
      fields: expect.arrayContaining([
        { name: "Parent", value: "FOR-1 Shop" },
        { name: "Priority", value: "High" },
      ]),
    });
  });

  it("relate no issue that is missing, closes a loop or has an original", async () => {
    const { workspaceId, start } = await team();
    for (let count = 0; count < 4; count += 1) {
      await addIssue(mira, workspaceId);
    }
    await mira.ask(endpoints.trashIssue, { workspaceId, number: "4" }, null);
    await start(true, [
      change("2", { parent: "1" }),
      relate("1", "blocks", "2"),
      relate("3", "duplicate_of", "1"),
    ]);
    const before = (await stored(workspaceId)).relations;
    const missing = "There is no issue FOR-4. It may be in Trash.";
    const circle = "This would close a loop between FOR-1 and FOR-2.";
    const wrong: Array<[Call, string]> = [
      [change("1", { status: "done", parent: "4" }), missing],
      [create({ title: "Offer", parent: "4" }), missing],
      [relate("1", "related", "4"), missing],
      [
        change("1", { status: "done", parent: "1" }),
        "FOR-1 is this issue itself. Name another one.",
      ],
      [change("1", { status: "done", parent: "2" }), circle],
      [relate("1", "blocked_by", "2"), circle],
      [relate("1", "duplicate_of", "3"), "This would close a loop between FOR-1 and FOR-3."],
      [
        relate("3", "duplicate_of", "2"),
        "FOR-3 is a duplicate of another issue already. Give it another status first.",
      ],
    ];
    const target = await start(
      true,
      wrong.map(([call]) => call),
    );
    const said = (await changesIn(target)).map((it) => it?.kind === "issue" && it.text);
    expect(said).toEqual(wrong.map(([, why]) => `${why} Nothing was saved.`));
    const { relations, issues } = await stored(workspaceId);
    expect(relations).toEqual(before);
    expect(issues.map(({ status }) => status)).toEqual(["todo", "todo", "duplicate", "todo"]);
  });

  it("read nothing of a parent, a sub-issue or a relation in Trash, and do not name one", async () => {
    const { workspaceId, start } = await team();
    for (const title of ["Shop", "Zeppelin", "Zeppelin", "Zeppelin"]) {
      await addIssue(mira, workspaceId, { title });
    }
    await start(true, [
      change("1", { parent: "2" }),
      change("3", { parent: "1" }),
      relate("1", "duplicate_of", "4"),
    ]);
    for (const number of ["2", "3", "4"]) {
      await mira.ask(endpoints.trashIssue, { workspaceId, number }, null);
    }
    const target = await start(true, [
      open("1"),
      change("1", { parent: null, status: "todo" }),
      open("1"),
    ]);
    const log = JSON.stringify((await stored(workspaceId)).log);
    for (const part of ['"relations":[]', '"subIssues":{"of":0,"done":0,"issues":[]}']) {
      expect(log).toContain(part);
    }
    expect(log).not.toContain('"parent":{');
    const said = (await changesIn(target)).map((it) => it?.kind === "issue" && it.text);
    expect(said).toEqual([
      "Changed FOR-1: status Duplicate → To do, parent An issue in Trash → No parent, no longer duplicate of An issue in Trash.",
    ]);
    expect((await stored(workspaceId)).relations).toHaveLength(1);
  });

  it(
    "close no loop and no duplicate of each other while a person does the opposite",
    { timeout: 120_000 },
    async () => {
      const ways: Array<[Call, ChangeIssueInput]> = [
        [change("1", { parent: "2" }), { property: "parent", from: null, to: 1 }],
        [
          relate("1", "duplicate_of", "2"),
          { property: "relation", side: "duplicate_of", other: 1, added: true, status: "todo" },
        ],
      ];
      for (const [call, input] of ways) {
        for (const isPersonFirst of [true, false]) {
          const { workspaceId, start } = await team();
          await addIssue(mira, workspaceId);
          await addIssue(mira, workspaceId);
          const statuses: Array<number> = [];
          const turns: Array<Turn> = [
            async () => {
              const target = { workspaceId, number: "2" };
              statuses.push((await jay.call(endpoints.changeIssue, target, input)).status);
              return null;
            },
            () => start(true, [call]),
          ];
          await inTurn(workspaceId, isPersonFirst ? turns : turns.toReversed());
          expect(statuses).toEqual([isPersonFirst ? 200 : 409]);
          const { relations, issues } = await stored(workspaceId);
          expect(relations).toMatchObject([
            isPersonFirst ? { source: 2, target: 1 } : { source: 1, target: 2 },
          ]);
          const closed = issues.flatMap((it) => (it.status === "duplicate" ? [it.number] : []));
          const [source] = isPersonFirst ? [2] : [1];
          expect(closed).toEqual(input.property === "relation" ? [source] : []);
        }
      }
    },
  );

  it("close no loop from two threads whose changes share no issue", async () => {
    const { workspaceId, start } = await team();
    for (let count = 0; count < 4; count += 1) {
      await addIssue(mira, workspaceId);
    }
    const ways = [
      (issue: string, other: string) => relate(issue, "blocks", other),
      (issue: string, other: string) => change(issue, { parent: other }),
    ];
    for (const [index, point] of ways.entries()) {
      await start(true, [point("1", "2"), point("3", "4")]);
      await inTurn(workspaceId, [
        () => start(true, [point("2", "3")]),
        () => start(true, [point("4", "1")]),
      ]);
      expect((await stored(workspaceId)).relations).toHaveLength(3 * (index + 1));
    }
  });

  it("put no issue below one that goes to Trash just before", async () => {
    const { workspaceId, start } = await team();
    await addIssue(mira, workspaceId);
    await inTurn(workspaceId, [
      () => jay.ask(endpoints.trashIssue, { workspaceId, number: "1" }, null),
      () => start(true, [create({ title: "Offer", parent: "1" })]),
    ]);
    await expect(stored(workspaceId)).resolves.toMatchObject({
      issues: [{ number: 1 }],
      relations: [],
    });
  });

  it(
    "relate nothing after a wait when what the card showed is no longer so",
    { timeout: 120_000 },
    async () => {
      const { workspaceId, agentId, start } = await team();
      for (const tool of ["create_issue", "change_issue"]) {
        await mira.ask(
          endpoints.setAgentTool,
          { workspaceId, agentId, tool },
          { rule: "ask", base: "on" },
        );
      }
      for (const title of ["Shop", "Terms", "Prices"]) {
        await addIssue(mira, workspaceId, { title });
      }
      const terms = { workspaceId, number: "2" };
      const setTitle = async (title: string) => {
        const { body, revision } = await issueNow(jay, workspaceId, 2);
        const input = { title, body, baseRevision: revision };
        return jay.ask(endpoints.saveIssueText, terms, input);
      };
      /** Allows the call after something else has happened, and returns what the card had shown. */
      const allowAfter = async (call: Call, meanwhile: Turn) => {
        const asked = await start(true, [call]);
        const card = await onlyCard(asked, mira);
        const shown = await jay.ask(
          endpoints.requestContent,
          { workspaceId, requestId: card.id },
          null,
        );
        await meanwhile();
        await allow(mira, asked, card);
        await untilRun(mira, asked, "complete");
        return shown;
      };
      const blocks = relate("1", "blocks", "2");
      await expect(allowAfter(blocks, () => setTitle("New terms"))).resolves.toMatchObject({
        fields: [{ name: "Blocks", value: "FOR-2 Terms" }],
      });
      expect(relationsOf(await issueNow(mira, workspaceId, 1))).toEqual([]);

      const trash = () => jay.ask(endpoints.trashIssue, terms, null);
      await expect(allowAfter(blocks, trash)).resolves.toMatchObject({
        fields: [{ name: "Blocks", value: "FOR-2 New terms" }],
      });
      await jay.ask(endpoints.restoreIssue, terms, null);
      await allowAfter(create({ title: "Photos", parent: "2" }), trash);
      await jay.ask(endpoints.restoreIssue, terms, null);
      expect(relationsOf(await issueNow(mira, workspaceId, 2))).toEqual([]);

      // The original that a new status takes away is another one by now, and has the same name.
      const shop = { workspaceId, number: "1" };
      await jay.ask(endpoints.changeIssue, shop, originalAt(2, true, "todo"));
      const reopens = allowAfter(change("1", { status: "todo" }), async () => {
        await jay.ask(endpoints.changeIssue, shop, originalAt(2, false, "duplicate"));
        return jay.ask(endpoints.changeIssue, shop, originalAt(3, true, "duplicate"));
      });
      await expect(reopens).resolves.toMatchObject({
        fields: [
          { name: "Status", value: "Duplicate → To do" },
          { name: "No longer duplicate of", value: "FOR-2 New terms" },
        ],
      });
      await expect(issueNow(mira, workspaceId, 1)).resolves.toMatchObject({ status: "duplicate" });

      // Both parents are in Trash, so the card calls them the same.
      const setParent = async (from: number | null, to: number) => {
        await jay.ask(endpoints.changeIssue, shop, { property: "parent", from, to });
        return jay.ask(endpoints.trashIssue, { workspaceId, number: String(to) }, null);
      };
      await addIssue(mira, workspaceId, { title: "Old plan" });
      await addIssue(mira, workspaceId, { title: "New plan" });
      await setParent(null, 4);
      const leaves = allowAfter(change("1", { parent: null }), () => setParent(4, 5));
      await expect(leaves).resolves.toMatchObject({
        fields: [{ name: "Parent", value: "An issue in Trash → No parent" }],
      });
      await expect(issueNow(mira, workspaceId, 1)).resolves.toMatchObject({ parent: 5 });

      // How the other issue stands is not on the card.
      const status: ChangeIssueInput = { property: "status", from: "todo", to: "done" };
      await allowAfter(relate("3", "related", "2"), () =>
        jay.ask(endpoints.changeIssue, terms, status),
      );
      expect(relationsOf(await issueNow(mira, workspaceId, 3))).toEqual([
        "duplicated_by 1",
        "related 2",
      ]);
    },
  );
});

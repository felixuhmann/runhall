import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { api, endpoints } from "@company/shared";
import type { AgentAccess, ChangeIssueInput, CreateIssueInput, Issue } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { allow } from "./cards.ts";
import {
  addComment,
  addIssue,
  db,
  found,
  holdAfter,
  holdAnswer,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  refusedFor,
  replaceModel,
  requestsAbout,
  say,
  setPersonBudget,
  stored,
  untilBlocked,
  untilRun,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let mira: Person;
let jay: Person;
let sam: Person;

beforeAll(async () => {
  [mira, jay, sam] = await Promise.all([person("Mira"), person("Jay Liu"), person("Sam")]);
});

interface Place {
  workspaceId: string;
  number: number;
}
const inAddress = ({ workspaceId, number }: Place) => ({ workspaceId, number: String(number) });
const see = (who: Person, at: Place) => who.ask(api.issues.read, inAddress(at), null);
const change = (who: Person, at: Place, input: ChangeIssueInput) =>
  who.call(api.issues.change, inAddress(at), input);
const choose = (who: Person, at: Place, from: string | null, to: string | null) =>
  change(who, at, { property: "agent", from, to });
const give = async (who: Person, at: Place, agentId: string): Promise<Issue> =>
  who.ask(api.issues.change, inAddress(at), { property: "agent", from: null, to: agentId });
const write = (who: Person, at: Place, body: string, id: string = randomUUID()) =>
  who.call(api.issues.comment, inAddress(at), { id, parentId: null, body });
const named = (id: string) => `<agent:${id}>`;
/** A message that the scripted model follows. */
const calls = (...steps: Array<Array<{ name: string; input: object }>>) =>
  `Calls: ${JSON.stringify(steps)}`;
const said = ({ activity }: Issue) =>
  activity.flatMap((line) => (line.kind === "comment" ? [line, ...line.replies] : []));
/** The first request to the model with these words. */
const sentAbout = (words: string) => JSON.stringify(requestsAbout(words)[0]?.body);
const isAnswered = async (request: Promise<Response>) => (await request).status;

const PUBLIC: AgentAccess = { kind: "public", reads: [], edits: [] };
const PRIVATE: AgentAccess = { kind: "private" };

async function team() {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  await join(mira, workspaceId, sam);
  await mira.ask(
    api.workspaces.edit,
    { workspaceId },
    { name: "Forma", timeZone: "Europe/Vienna", issuePrefix: "FOR" },
  );
  const create = async (
    maker: Person,
    name: string,
    model: string | null = "follows",
    access = PUBLIC,
  ) => {
    const agentId = randomUUID();
    await maker.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name,
        access,
        skillIds: [],
        face: "🦊",
        instructions: "Help.",
        model: model === null ? null : await pickModel(mira, workspaceId, model),
      },
    );
    return agentId;
  };
  const add = async (input: Partial<CreateIssueInput> = {}): Promise<Place> => {
    const { number } = await addIssue(mira, workspaceId, input);
    return { workspaceId, number };
  };
  /** The threads of an issue as they are stored, with what people wrote in them. */
  const threadsOf = async ({ number }: Place) => {
    const { conversations, log } = await stored(workspaceId);
    return conversations
      .filter((thread) => thread.issueNumber === number)
      .map(({ id, agentId, privateTo }) => ({
        target: { workspaceId, conversationId: id },
        agentId,
        privateTo,
        words: log.flatMap((event) =>
          event.conversationId === id && ["question", "message"].includes(event.kind)
            ? [event.words]
            : [],
        ),
      }));
  };
  const onlyThread = async (at: Place) => {
    const threads = await threadsOf(at);
    expect(threads).toHaveLength(1);
    return threads[0]!;
  };
  /** Everything that a refusal could leave behind. */
  const everything = async () => {
    const { issues, workEvents, comments, followers, conversations, runs, log } =
      await stored(workspaceId);
    return { issues, workEvents, comments, followers, conversations, runs, log };
  };
  return { workspaceId, create, add, threadsOf, onlyThread, everything };
}

describe.concurrent("an agent on an issue", () => {
  it("starts at once in one shared thread, reports there and leaves the assignee", async () => {
    const { create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo", "issue-worker");
    const at = await add({ title: "Figures for May", assigneeId: jay.id, status: "backlog" });
    const given = await give(jay, at, cleo);
    expect(given).toMatchObject({
      status: "in_progress",
      assignee: { userId: jay.id },
      agent: { id: cleo, name: "Cleo", face: "🦊" },
      threads: [{ agent: { id: cleo }, isWaiting: false }],
      following: true,
    });
    expect(given.activity.slice(-2)).toMatchObject([
      { kind: "agent", from: null, to: { id: cleo, name: "Cleo" }, by: { name: "Jay Liu" } },
      { kind: "status", from: "backlog", to: "in_progress", by: { name: "Jay Liu" } },
    ]);
    const { target, words, privateTo } = await onlyThread(at);
    expect({ words, privateTo }).toEqual({ words: ["Work on FOR-1."], privateTo: null });
    await untilRun(jay, target, "complete");
    const done = await see(sam, at);
    expect(done).toMatchObject({ status: "in_review", assignee: { userId: jay.id } });
    expect(done.threads).toMatchObject([{ id: target.conversationId, status: "complete" }]);
    expect(said(done)).toMatchObject([
      { body: "The figures are ready.", by: { name: "Cleo" }, thread: target && { agentId: cleo } },
    ]);
    const thread = await jay.ask(api.threads.read, target, null);
    expect(thread).toMatchObject({ title: "Work on FOR-1", issueNumber: 1, shared: true });
  });

  it("gets instructions for the issue there and nowhere else", async () => {
    const { create, add, onlyThread, workspaceId } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const at = await add();
    const words = `Look ${randomUUID()}`;
    await addComment(jay, at, `${named(cleo)} ${words}`);
    await untilRun(jay, (await onlyThread(at)).target, "complete");
    const elsewhere = `Look ${randomUUID()}`;
    const target = { workspaceId, conversationId: randomUUID() };
    await jay.ask(api.conversations.ask, target, {
      agentId: cleo,
      shared: true,
      question: elsewhere,
      files: [],
      skills: [],
    });
    await untilRun(jay, target, "complete");
    expect(sentAbout(words)).toContain("For work on FOR-1, read_issue first.");
    expect(sentAbout(elsewhere)).not.toContain("For work on");
  });

  it("tells its person of a result once, also when it flags the same", async () => {
    const { create, add, onlyThread, workspaceId } = await team();
    const cleo = await create(mira, "Cleo");
    const at = await add();
    const report = { name: "comment_on_issue", input: { issue: "FOR-1", text: "Ready." } };
    const flag = { name: "flag_result", input: { line: "FOR-1 is ready" } };
    await addComment(jay, at, `${named(cleo)} ${calls([report], [flag])}`);
    const { target } = await onlyThread(at);
    await untilRun(jay, target, "complete");
    const { news, issues } = await jay.ask(endpoints.inbox, { workspaceId }, null);
    expect({ news, heard: issues.flatMap(({ items }) => items) }).toMatchObject({
      news: [],
      heard: [{ kind: "comment", text: "Ready.", by: { name: "Cleo" } }],
    });
  });

  it("flags a result while the issue is in Trash, where nobody can comment", async () => {
    const { create, add, onlyThread, workspaceId } = await team();
    const cleo = await create(mira, "Cleo");
    const at = await add();
    await give(jay, at, cleo);
    const { target } = await onlyThread(at);
    await untilRun(jay, target, "complete");
    await jay.ask(api.issues.trash, inAddress(at), null);
    const report = { name: "comment_on_issue", input: { issue: "FOR-1", text: "Ready." } };
    const flag = { name: "flag_result", input: { line: "FOR-1 is ready" } };
    await say(jay, target, calls([report], [flag]));
    await untilRun(jay, target, "complete");
    const { news, issues } = await jay.ask(endpoints.inbox, { workspaceId }, null);
    expect(issues).toEqual([]);
    expect(news.flatMap(({ items }) => items)).toMatchObject([
      { kind: "flagged", line: "FOR-1 is ready" },
    ]);
  });

  it("goes on with the model it has now when that of its thread was removed", async () => {
    const { create, add, onlyThread, workspaceId } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const at = await add();
    await give(jay, at, cleo);
    const { target } = await onlyThread(at);
    await untilRun(jay, target, "complete");
    const next = await replaceModel(mira, jay, target, "follows");
    const go = () => write(jay, at, `${named(cleo)} go on`);
    await expect(outcome(go())).resolves.toEqual(problem(409, "model_removed"));
    const { newest } = await mira.ask(api.agents.read, { workspaceId, agentId: cleo }, null);
    await mira.ask(
      api.agents.save,
      { workspaceId, agentId: cleo },
      {
        name: "Cleo",
        face: "🦊",
        instructions: "Help.",
        model: next,
        skillIds: [],
        base: { version: newest.number, name: "Cleo", face: "🦊" },
      },
    );
    expect(await isAnswered(go())).toBe(200);
    await expect(untilRun(jay, target, "complete")).resolves.toMatchObject({ model: next });
  });

  it("of one person shows everyone who works, and only that person where", async () => {
    const { create, add, onlyThread, workspaceId } = await team();
    const scout = await create(jay, "Scout", "issue-worker", PRIVATE);
    const at = await add();
    const words = `Private ${randomUUID()}`;
    await give(jay, at, scout);
    const { target, privateTo } = await onlyThread(at);
    expect(privateTo).toBe(jay.id);
    await untilRun(jay, target, "complete");
    await say(jay, target, words);
    const seen = await see(sam, at);
    expect(seen).toMatchObject({ agent: { id: scout, name: "Scout" }, threads: [] });
    expect(said(seen)).toMatchObject([{ by: { name: "Scout" }, thread: null }]);
    expect(JSON.stringify(seen)).not.toContain(target.conversationId);
    expect((await see(jay, at)).threads).toMatchObject([{ id: target.conversationId }]);
    await expect(outcome(sam.call(api.conversations.read, target, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    // Sam gets a thread of their own once Jay shares the agent.
    await jay.ask(api.agents.share, { workspaceId, agentId: scout }, { userIds: [sam.id] });
    await addComment(sam, at, `${named(scout)} and for me?`);
    const threads = async (who: Person) => (await see(who, at)).threads.map(({ id }) => id);
    const [ofSam] = await threads(sam);
    expect(ofSam).toBeDefined();
    expect(await threads(jay)).toEqual([target.conversationId]);
    expect(ofSam).not.toBe(target.conversationId);
  });

  it("gets the whole comment that names it once, and changes no property for it", async () => {
    const { create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo");
    const at = await add();
    const body = `${named(cleo)}, ask <person:${sam.id}>. ${named(cleo)}, is it right?`;
    const id = randomUUID();
    expect(await isAnswered(write(jay, at, body, id))).toBe(200);
    await jay.ask(api.issues.comment, inAddress(at), {
      id: randomUUID(),
      parentId: id,
      body: `And ${named(cleo)}, hurry.`,
    });
    const { words } = await onlyThread(at);
    expect(words).toEqual([
      "Comment on FOR-1:\n\n@Cleo, ask @Sam. @Cleo, is it right?",
      "Reply on FOR-1:\n\nAnd @Cleo, hurry.",
    ]);
    const issue = await see(sam, at);
    expect(issue).toMatchObject({ status: "todo", agentId: null });
    expect(said(issue)[0]?.mentions).toEqual([
      { kind: "agent", id: cleo, name: "Cleo" },
      { kind: "person", id: sam.id, name: "Sam" },
    ]);
  });

  it("hears nothing of a changed comment, or of one that an agent writes", async () => {
    const { create, add, threadsOf, workspaceId } = await team();
    const [cleo, scout] = [await create(mira, "Cleo"), await create(mira, "Scout")];
    const at = await add();
    const commentId = await addComment(jay, at, "Ask someone.");
    await jay.ask(
      api.issues.editComment,
      { ...inAddress(at), commentId },
      { body: `Ask ${named(scout)}.` },
    );
    const target = { workspaceId, conversationId: randomUUID() };
    await jay.ask(api.conversations.ask, target, {
      agentId: cleo,
      shared: true,
      files: [],
      skills: [],
      question: calls([
        { name: "comment_on_issue", input: { issue: "1", text: "@Scout, please look." } },
        { name: "comment_on_issue", input: { issue: "1", text: `${named(scout)}, please.` } },
      ]),
    });
    await untilRun(jay, target, "complete");
    expect(said(await see(jay, at)).map(({ body }) => body)).toEqual([
      `Ask ${named(scout)}.`,
      "@Scout, please look.",
    ]);
    await expect(threadsOf(at)).resolves.toEqual([]);
  });

  it("is told once, however often the same choice or the same comment arrives", async () => {
    const { create, add, threadsOf, onlyThread, everything } = await team();
    const [cleo, scout] = [await create(mira, "Cleo", "works"), await create(mira, "Scout")];
    const at = await add();
    const id = randomUUID();
    await give(jay, at, cleo);
    expect(await isAnswered(write(jay, at, `${named(cleo)} again`, id))).toBe(200);
    const { target } = await onlyThread(at);
    await untilRun(jay, target, "complete");
    await change(jay, at, { property: "status", from: "in_progress", to: "backlog" });
    const before = await everything();
    expect(before.issues).toMatchObject([{ status: "backlog" }]);
    expect(await isAnswered(choose(jay, at, null, cleo))).toBe(200);
    // Someone else who wants the same has it already.
    expect(await isAnswered(choose(sam, at, null, cleo))).toBe(200);
    expect(await isAnswered(write(jay, at, `${named(cleo)} again`, id))).toBe(200);
    // The ID is known, so what else the words name now does not matter.
    await write(jay, at, `${named(scout)} instead`, id);
    await expect(everything()).resolves.toEqual(before);
    // Of two different choices one wins.
    const other = await add();
    const statuses = await Promise.all(
      [cleo, scout].map((agentId) => isAnswered(choose(jay, other, null, agentId))),
    );
    expect(new Set(statuses)).toEqual(new Set([200, 409]));
    await expect(threadsOf(other)).resolves.toHaveLength(1);
  });

  it("leaves everything as it was when one of them cannot start", async () => {
    const { workspaceId, create, add, everything } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const [hidden, gone] = [
      await create(mira, "Hidden", "works", PRIVATE),
      await create(mira, "Gone", "works"),
    ];
    await mira.ask(api.agents.delete, { workspaceId, agentId: gone }, null);
    const [at, trashed] = [await add(), await add()];
    await mira.ask(api.issues.trash, inAddress(trashed), null);
    // What Jay uses here is more than their budget later.
    const spent = { workspaceId, conversationId: randomUUID() };
    const question = { agentId: cleo, shared: true, question: "Hello", files: [], skills: [] };
    await jay.ask(api.conversations.ask, spent, question);
    await untilRun(jay, spent, "complete");
    const before = await everything();
    const invalid = problem(400, "invalid");
    for (const agentId of [hidden, gone, randomUUID()]) {
      await expect(outcome(choose(jay, at, null, agentId))).resolves.toEqual(invalid);
      await expect(
        outcome(write(jay, at, `${named(cleo)} and ${named(agentId)}, look.`)),
      ).resolves.toEqual(invalid);
    }
    const missing = problem(404, "not_found");
    await expect(outcome(choose(jay, trashed, null, cleo))).resolves.toEqual(missing);
    await expect(outcome(write(jay, trashed, `${named(cleo)} look.`))).resolves.toEqual(missing);
    await setPersonBudget(mira, workspaceId, jay, { unit: "usd", amount: 0.0001 });
    await expect(outcome(choose(jay, at, null, cleo))).resolves.toEqual(refusedFor(jay));
    await expect(outcome(write(jay, at, `${named(cleo)} look.`))).resolves.toEqual(refusedFor(jay));
    await expect(everything()).resolves.toEqual(before);
    // Without an agent the same comment is saved.
    expect(await isAnswered(write(jay, at, "Look."))).toBe(200);
  });

  it("needs a model before anything is saved", async () => {
    const { create, add, everything } = await team();
    const cleo = await create(mira, "Cleo", null);
    const at = await add();
    const before = await everything();
    const refused = problem(409, "model_removed");
    await expect(outcome(choose(jay, at, null, cleo))).resolves.toEqual(refused);
    await expect(outcome(write(jay, at, `${named(cleo)} look.`))).resolves.toEqual(refused);
    await expect(everything()).resolves.toEqual(before);
  });

  it("goes on in its thread when the issue gets another one, or none", async () => {
    const { create, add, threadsOf } = await team();
    const [cleo, scout] = [
      await create(mira, "Cleo", "works"),
      await create(mira, "Scout", "works"),
    ];
    const at = await add({ status: "in_review" });
    await give(jay, at, cleo);
    expect(await isAnswered(choose(sam, at, cleo, scout))).toBe(200);
    expect(await isAnswered(choose(sam, at, scout, null))).toBe(200);
    const threads = await threadsOf(at);
    expect(threads.map(({ words }) => words)).toEqual([["Work on FOR-1."], ["Work on FOR-1."]]);
    for (const { target } of threads) {
      await untilRun(jay, target, "complete");
    }
    const issue = await see(jay, at);
    // What was in review does not go back.
    expect(issue).toMatchObject({ status: "in_review", agent: null });
    expect(issue.activity.map((line) => line.kind)).toEqual(["created", "agent", "agent", "agent"]);
    // The same agent again starts again, in the same thread.
    await give(jay, at, cleo);
    const ofCleo = (await threadsOf(at)).filter(({ agentId }) => agentId === cleo);
    expect(ofCleo.map(({ words }) => words)).toEqual([["Work on FOR-1.", "Work on FOR-1."]]);
  });

  it("goes on when its issue moves to another project, and gives a part of it no agent", async () => {
    const { workspaceId, create, add, onlyThread, threadsOf } = await team();
    const cleo = await create(mira, "Cleo");
    const project = async (name: string) => {
      const id = randomUUID();
      const rest = { summary: null, leadId: null, startOn: null, targetOn: null, companyId: null };
      await mira.ask(
        api.projects.create,
        { workspaceId },
        { ...rest, id, name, status: "backlog" },
      );
      return id;
    };
    const [mobile, web] = [await project("Mobile"), await project("Web")];
    const milestoneId = randomUUID();
    await mira.ask(
      api.projects.change,
      { workspaceId, projectId: mobile },
      {
        property: "milestone",
        id: milestoneId,
        from: null,
        to: { name: "Beta", dueOn: "2027-01-08" },
      },
    );
    const from = { projectId: mobile, milestoneId };
    const at = await add({ priority: "high", assigneeId: jay.id, assignment: from });
    await give(jay, at, cleo);
    const { target } = await onlyThread(at);
    await untilRun(jay, target, "complete");

    const words = `Split ${randomUUID()}`;
    const held = holdAnswer(words);
    const part = { name: "create_issue", input: { title: "A part", parent: "FOR-1" } };
    const report = { name: "change_issue", input: { issue: "FOR-1", status: "in_review" } };
    const look = { name: "read_issue", input: { issue: "FOR-1" } };
    await say(jay, target, `${words} ${calls([part, report], [look])}`);
    await held.entered;
    const to = { projectId: web, milestoneId: null };
    expect((await change(sam, at, { property: "project", from, to })).status).toBe(200);
    held.release();
    await untilRun(jay, target, "complete");

    const moved = await see(jay, at);
    expect(moved).toMatchObject({
      status: "in_review",
      assignee: { userId: jay.id },
      agent: { id: cleo },
      assignment: to,
      threads: [{ id: target.conversationId }],
    });
    expect(moved.activity.at(-1)).toMatchObject({ kind: "status", by: { name: "Cleo" } });
    expect(JSON.stringify(requestsAbout(words).at(-1)?.body)).toMatch(
      /project.{1,99}name[\\":]+Web/u,
    );
    const below = { workspaceId, number: 2 };
    await expect(see(jay, below)).resolves.toMatchObject({
      title: "A part",
      parent: 1,
      priority: "high",
      assignment: to,
      agent: null,
      threads: [],
    });
    await expect(threadsOf(below)).resolves.toEqual([]);
  });

  it("lets whoever chose it follow the issue, unless they stopped that", async () => {
    const { create, add } = await team();
    const cleo = await create(mira, "Cleo", "works");
    expect(await give(jay, await add(), cleo)).toMatchObject({ following: true });
    const at = await add();
    await jay.ask(api.issues.follow, inAddress(at), { following: true });
    await jay.ask(api.issues.follow, inAddress(at), { following: false });
    expect(await give(jay, at, cleo)).toMatchObject({ following: false });
  });

  it("keeps its thread while the issue is in Trash, without a link to it", async () => {
    const { create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const at = await add();
    await give(jay, at, cleo);
    const { target } = await onlyThread(at);
    await untilRun(jay, target, "complete");
    const linked = async () => (await jay.ask(api.threads.read, target, null)).issueNumber;
    expect(await linked()).toBe(at.number);
    await jay.ask(api.issues.trash, inAddress(at), null);
    expect(await linked()).toBeNull();
    const words = `Still there ${randomUUID()}`;
    await say(jay, target, words);
    await untilRun(jay, target, "complete");
    expect(sentAbout(words)).toContain("Work on FOR-1.");
    expect(sentAbout(words)).not.toContain("For work on");
    await jay.ask(api.issues.restore, inAddress(at), null);
    expect(await linked()).toBe(at.number);
    await addComment(jay, at, `${named(cleo)} go on`);
    expect((await onlyThread(at)).target).toEqual(target);
  });

  it("leaves its issues when someone deletes it, and its name stays in the activity", async () => {
    const { workspaceId, create, add } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const at = await add();
    await give(jay, at, cleo);
    const list = (since: string | null) => jay.ask(api.issues.list, { workspaceId }, { since });
    const before = await list(null);
    expect(before).toMatchObject({ agents: [{ id: cleo }], issues: [{ agentId: cleo }] });
    await mira.ask(api.agents.delete, { workspaceId, agentId: cleo }, null);
    expect(await list(before.cursor)).toMatchObject({ agents: [], issues: [{ agentId: null }] });
    const { agent, threads, activity } = await see(jay, at);
    expect({ agent, threads }).toEqual({ agent: null, threads: [] });
    expect(activity.at(-1)).toMatchObject({
      kind: "agent",
      by: { name: "Mira" },
      from: { id: cleo, name: "Cleo" },
      to: null,
    });
  });

  it("is a filter for agents too, also when they cannot use the one they look for", async () => {
    const { workspaceId, create, add } = await team();
    const [desk, scout] = [
      await create(mira, "Desk"),
      await create(jay, "Scout", "works", PRIVATE),
    ];
    const at = await add({ title: "With Scout" });
    await add({ title: "Alone" });
    await give(jay, at, scout);
    const words = `Look ${randomUUID()}`;
    const target = { workspaceId, conversationId: randomUUID() };
    await mira.ask(api.conversations.ask, target, {
      agentId: desk,
      shared: true,
      files: [],
      skills: [],
      question: `${words} ${calls([
        { name: "find_issues", input: { agent: ["scout"] } },
        { name: "find_issues", input: { agent: ["none"] } },
        { name: "find_issues", input: { agent: ["Kim"] } },
        { name: "read_issue", input: { issue: "1" } },
      ])}`,
    });
    const { events } = await untilRun(mira, target, "complete");
    const shown = await Promise.all(
      events
        .filter(({ kind }) => kind === "step")
        .map(({ position }) =>
          mira.ask(
            api.conversations.readStepResults,
            { ...target, position: String(position) },
            null,
          ),
        ),
    );
    const [withScout, alone, unknown] = shown.flatMap(({ results }) => results);
    expect(withScout).toMatch(/^- \[FOR-1 With Scout\][^\n]*$/u);
    expect(alone).toMatch(/^- \[FOR-2 Alone\][^\n]*$/u);
    expect(unknown).toContain("There is no agent called “Kim”. The agents are");
    // What the last call gave the model.
    const { messages } = z
      .object({ messages: z.array(z.unknown()) })
      .parse(requestsAbout(words).at(-1)?.body);
    expect(JSON.stringify(messages.at(-1))).toMatch(/agent[\\":]+Scout.*createdBy/u);
  });
});

describe("several people at once", () => {
  it("share one thread, while its agent comments on the issue", { timeout: 240_000 }, async () => {
    const { create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo");
    for (let round = 1; round <= 20; round += 1) {
      const at = await add();
      const report = (text: string) =>
        `${text} ${calls([{ name: "comment_on_issue", input: { issue: String(at.number), text } }])}`;
      const both = (what: string) =>
        Promise.all(
          [jay, sam].map((who) =>
            isAnswered(write(who, at, `${named(cleo)} ${report(`${what} ${who.name}`)}`)),
          ),
        );
      expect(await both("First")).toEqual([200, 200]);
      // Cleo works on these by now, and comments between the next ones.
      expect(await both("Second")).toEqual([200, 200]);
      const { target, words } = await onlyThread(at);
      const who = words.map((text) => /@Cleo (\w+ \w+)/u.exec(text)?.[1]);
      expect(who).toHaveLength(4);
      expect(new Set(who.slice(0, 2))).toEqual(new Set(["First Jay", "First Sam"]));
      expect(new Set(who.slice(2))).toEqual(new Set(["Second Jay", "Second Sam"]));
      await untilRun(jay, target, "complete");
    }
  });

  it("name agents in any order, new ones and known ones", { timeout: 120_000 }, async () => {
    const { create, add, threadsOf } = await team();
    const [cleo, scout] = [
      await create(mira, "Cleo", "works"),
      await create(mira, "Scout", "works"),
    ];
    for (let round = 1; round <= 10; round += 1) {
      const at = await add();
      if (round % 2 === 0) {
        await give(jay, at, scout);
      }
      const statuses = await Promise.all([
        isAnswered(write(jay, at, `${named(cleo)} ${named(scout)}`)),
        isAnswered(write(sam, at, `${named(scout)} ${named(cleo)}`)),
      ]);
      expect(statuses).toEqual([200, 200]);
      const threads = await threadsOf(at);
      expect(threads).toHaveLength(2);
      for (const { agentId, words } of threads) {
        const extra = round % 2 === 0 && agentId === scout ? 1 : 0;
        expect(words).toHaveLength(2 + extra);
      }
    }
  });

  it("take turns on the threads of the issue before they look for one", async () => {
    const { workspaceId, create, add, onlyThread, threadsOf } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const at = await add();
    const { waiting } = await inScope(db, { userId: mira.id, workspaceId }, async (tx) => {
      const lock = `issue threads:${workspaceId}:${at.number}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      const first = isAnswered(write(jay, at, `${named(cleo)} one`));
      const second = isAnswered(choose(sam, at, null, cleo));
      await untilBlocked(tx, 2);
      await expect(threadsOf(at)).resolves.toEqual([]);
      // Nobody else waits for them.
      expect(await isAnswered(write(sam, at, "Meanwhile"))).toBe(200);
      return { waiting: Promise.all([first, second]) };
    });
    expect(await waiting).toEqual([200, 200]);
    expect((await onlyThread(at)).words).toHaveLength(2);
  });

  it("reach an agent at the moment when it comments", async () => {
    const { workspaceId, create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo");
    const at = await add();
    const text = `Report ${randomUUID()}`;
    const held = holdAfter(text, text);
    const report = { name: "comment_on_issue", input: { issue: String(at.number), text } };
    await addComment(jay, at, `${named(cleo)} ${calls([report])}`);
    await held.entered;
    const { waiting } = await inScope(db, { userId: mira.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "issue"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "number" = ${at.number} FOR UPDATE`;
      const written = isAnswered(write(sam, at, `${named(cleo)} and me?`));
      await untilBlocked(tx, 1);
      // Sam is first at the issue. Had Sam not locked the thread before it, Cleo would have it now.
      held.release();
      await vi.waitFor(() => untilBlocked(tx, 2), { timeout: 15_000 });
      return { waiting: written };
    });
    expect(await waiting).toBe(200);
    const { target, words } = await onlyThread(at);
    expect(words).toHaveLength(2);
    await untilRun(jay, target, "complete");
    // After a deadlock another worker would take the run over and hide it.
    expect((await stored(workspaceId)).runs.map(({ claim }) => claim)).toEqual([1]);
    expect(said(await see(jay, at)).map(({ body }) => body)).toContain(text);
  });

  it("reach an agent whose task waits for approval on the same issue", async () => {
    const { workspaceId, create, add, onlyThread } = await team();
    const [cleo, helper] = [await create(mira, "Cleo"), await create(mira, "Helper")];
    await mira.ask(
      api.agentTools.set,
      { workspaceId, agentId: helper, tool: "comment_on_issue" },
      { rule: "ask", base: "on" },
    );
    for (let round = 1; round <= 2; round += 1) {
      const at = await add();
      const task = calls([
        { name: "comment_on_issue", input: { issue: String(at.number), text: "From below" } },
      ]);
      const delegate = {
        name: "delegate",
        input: { tasks: [{ title: "Look", task, agentId: helper }] },
      };
      await addComment(jay, at, `${named(cleo)} ${calls([delegate])}`);
      const { target } = await onlyThread(at);
      // The task holds the issue and then wakes the threads above it, while a person writes there.
      const { waiting } = await inScope(db, { userId: mira.id, workspaceId }, async (tx) => {
        await tx.$queryRaw`
          SELECT 1 FROM "issue"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "number" = ${at.number} FOR UPDATE`;
        await vi.waitFor(() => untilBlocked(tx, 1), { timeout: 20_000 });
        const written = isAnswered(write(sam, at, `${named(cleo)} and me?`));
        await untilBlocked(tx, 2);
        return { waiting: written };
      });
      expect(await waiting).toBe(200);
      const card = await vi.waitFor(async () => {
        const { requests } = await read(jay, target);
        expect(requests).toHaveLength(1);
        return requests[0]!;
      }, 20_000);
      await allow(jay, target, card);
      await vi.waitFor(
        async () => {
          expect(said(await see(jay, at)).map(({ body }) => body)).toContain("From below");
        },
        { timeout: 20_000 },
      );
      expect((await onlyThread(at)).words).toHaveLength(2);
    }
  });
});

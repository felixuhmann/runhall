import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { PickedModel } from "@company/shared";
import { beforeAll, expect, it } from "vite-plus/test";
import { onlyCard } from "./cards.ts";
import { outcome, problem, untilRun, work } from "./harness.ts";
import type { Person } from "./harness.ts";
import { addAgent, addSkill, requestsOf, skillTeam, unique } from "./skill-harness.ts";
import { HOUR, inTime, listOf, organize, threadOf } from "./threads.ts";
import type { Move } from "./threads.ts";

let mira: Person;
let jay: Person;
let workspaceId: string;
let model: PickedModel;

beforeAll(async () => {
  ({ mira, jay, workspaceId, model } = await skillTeam("teammate"));
  await work();
});

const ask = async (agentId: string, question: string, skills: Array<string> = []) => {
  const target = { workspaceId, conversationId: randomUUID() };
  await jay.ask(api.conversations.ask, target, {
    agentId,
    shared: false,
    question,
    files: [],
    skills,
  });
  await untilRun(jay, target, "complete");
  return target;
};

it("starting a skill brings back a snoozed or settled thread, and one that is gone does not", async () => {
  const agentId = await addAgent(jay, workspaceId, model);
  const moves: Array<Move> = [{ action: "snooze", until: inTime(HOUR) }, { action: "settle" }];
  for (const move of moves) {
    const [name, tag] = [unique(), unique()];
    const skill = await addSkill(mira, workspaceId, name, { body: "Chosen method" });
    const target = await ask(agentId, "Who? Continue.");
    const { place } = await organize(jay, target, move);
    expect(place.kind).not.toBe("active");
    const say = { id: randomUUID(), text: `/${name} ${tag}`, files: [], skills: [skill.skillId] };
    await mira.ask(api.skills.archive, skill, null);
    await expect(outcome(jay.call(api.conversations.say, target, say))).resolves.toEqual(
      problem(409, "skill_gone"),
    );
    expect((await threadOf(jay, target)).place).toEqual(place);

    await mira.ask(api.skills.unarchive, skill, null);
    await jay.ask(api.conversations.say, target, say);
    expect((await threadOf(jay, target)).place).toEqual({ kind: "active" });
    await untilRun(jay, target, "complete");
    expect(JSON.stringify(requestsOf(tag).at(-1))).toContain("Chosen method");
  }
});

it("a thread that a skill started has the words of the person in the lists and the inbox", async () => {
  const name = unique();
  const { skillId } = await addSkill(mira, workspaceId, name, { body: "Chosen method" });
  const agentId = await addAgent(jay, workspaceId, model);
  const flag = { name: "flag_result", input: { line: "The report is ready" } };
  const question = `/${name} for June. Calls: ${JSON.stringify([flag])}`;
  const { conversationId: id } = await ask(agentId, question, [skillId]);
  const { conversations } = await listOf(jay, { workspaceId, agentId }, "active");
  expect(conversations).toMatchObject([{ id, question }]);
  const { news } = await jay.ask(endpoints.inbox, { workspaceId }, null);
  expect(news.filter(({ thread }) => thread.id === id)).toMatchObject([
    { thread: { name: question }, items: [{ kind: "flagged", line: "The report is ready" }] },
  ]);
});

it("a skill that a person starts can have the agent settle the thread, and Ask still asks", async () => {
  const settle = { name: "organize_thread", input: { action: "settle" } };
  const flag = { name: "flag_result", input: { line: "The books are closed" } };
  const name = unique();
  // The scripted model makes the calls that it finds in the message, so these come from the skill.
  const { skillId } = await addSkill(mira, workspaceId, name, {
    body: `Close the books.\nCalls: ${JSON.stringify([flag, settle])}\nThen stop.`,
  });
  const agentId = await addAgent(jay, workspaceId, model);
  const target = await ask(agentId, `/${name} for June`, [skillId]);
  expect((await threadOf(jay, target)).place).toMatchObject({ kind: "settled", by: "Helper" });
  const { news } = await jay.ask(endpoints.inbox, { workspaceId }, null);
  expect(news.filter(({ thread }) => thread.id === target.conversationId)).toMatchObject([
    { items: [{ kind: "flagged", line: "The books are closed" }] },
  ]);

  const tool = { workspaceId, agentId, tool: "organize_thread" };
  await jay.ask(api.agentTools.set, tool, { rule: "ask", base: "on" });
  const asking = await ask(agentId, `/${name} for July`, [skillId]);
  expect((await threadOf(jay, asking)).place).toEqual({ kind: "active" });
  await expect(onlyCard(asking, jay)).resolves.toMatchObject({
    title: "Settle a thread",
    state: "open",
  });
});

it("a thread that an agent starts or writes into has the skills of its own agent, none started with /", async () => {
  const [chosen, theirs, tag] = [unique(), unique(), unique()];
  const own = await addSkill(mira, workspaceId, theirs);
  const finance = await addAgent(
    jay,
    workspaceId,
    model,
    [own.skillId],
    "public",
    "Finance " + tag,
  );
  const lead = await addAgent(jay, workspaceId, model, [], "public");
  const share = async (agentId: string, question: string, skills: Array<string>) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await jay.ask(api.conversations.ask, target, {
      files: [],
      agentId,
      shared: true,
      question,
      skills,
    });
    return { target, thread: await untilRun(jay, target, "complete") };
  };
  const { target: idle } = await share(finance, "Who? Continue.", []);
  const text = `Task /${chosen} for ${tag}`;
  const calls = [
    { name: "start_thread", input: { agentId: finance, text } },
    { name: "message_thread", input: { threadId: idle.conversationId, text, wake: true } },
  ];
  // The scripted model makes the calls that it finds in the message, so these come from the skill.
  const { skillId } = await addSkill(mira, workspaceId, chosen, {
    body: `Chosen method\nCalls: ${JSON.stringify(calls)}\nThen stop.`,
  });
  const { thread } = await share(lead, `/${chosen} now`, [skillId]);
  const started = thread.events.flatMap((event) =>
    event.kind === "result" && event.change?.kind === "thread" && event.change.isNew
      ? (event.change.thread?.id ?? [])
      : [],
  );
  expect(started).toHaveLength(1);
  for (const conversationId of [...started, idle.conversationId]) {
    const { events } = await untilRun(jay, { workspaceId, conversationId }, "complete");
    expect(events.findLast(({ kind }) => kind === "question")).toMatchObject({
      text,
      by: lead,
      for: jay.id,
      skills: [],
    });
  }
  const written = requestsOf(text)
    .filter(({ messages }) => String(messages[0]?.content).includes(`"Finance ${tag}"`))
    .map((request) => JSON.stringify(request));
  expect(written).toHaveLength(2);
  for (const request of written) {
    expect(request).toContain(`- ${theirs}: `);
    expect(request).not.toContain("Chosen method");
  }
});

it("a thread is found by the name of a skill that started it, never by the text of one", async () => {
  const [kind, name, secret, loaded] = [unique(), unique(), unique(), unique()];
  const { skillId } = await addSkill(mira, workspaceId, `weekly-${kind}`, { body: secret });
  const other = await addSkill(mira, workspaceId, name, { body: loaded });
  const agentId = await addAgent(jay, workspaceId, model, [other.skillId]);
  const load = { name: "load_skill", input: { name } };
  const question = `/weekly-${kind} for June. Calls: ${JSON.stringify([load])}`;
  const { conversationId } = await ask(agentId, question, [skillId]);
  expect(JSON.stringify(requestsOf(kind).at(-1))).toContain(loaded);
  const threads = async (query: string) =>
    (await jay.ask(api.search.find, { workspaceId }, { query })).threads.map(({ id }) => id);
  for (const query of [`/weekly-${kind}`, `weekly-${kind}`, `"weekly ${kind}"`]) {
    await expect(threads(query)).resolves.toEqual([conversationId]);
  }
  await expect(threads(secret)).resolves.toEqual([]);
  await expect(threads(loaded)).resolves.toEqual([]);
});

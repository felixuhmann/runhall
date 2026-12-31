import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { PickedModel } from "@company/shared";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import { holdDeliveries, read, releaseDeliveries, untilRun, work } from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import {
  addAgent,
  addSkill,
  edit,
  listOf,
  requestsOf,
  skillTeam,
  unique,
} from "./skill-harness.ts";

let mira: Person;
let jay: Person;
let workspaceId: string;
let model: PickedModel;

beforeAll(async () => {
  ({ mira, jay, workspaceId, model } = await skillTeam("teammate"));
  await work();
});

const load = (name: string, file?: string) => ({ name: "load_skill", input: { name, file } });
const delegate = (task: string, agentId?: string) => ({
  name: "delegate",
  input: { tasks: [{ agentId, title: "Part", task }] },
});
const script = (word: "Calls" | "Then", ...calls: Array<{ name: string; input: object }>) =>
  `${word}: ${JSON.stringify(calls)}`;

const ask = async (
  agentId: string,
  question: string,
  skills: Array<string> = [],
  mention?: { kind: "agent"; id: string },
) => {
  const target = { workspaceId, conversationId: randomUUID() };
  await jay.ask(api.conversations.ask, target, {
    agentId,
    shared: false,
    question,
    files: [],
    skills,
    mention,
  });
  return target;
};

/** The thread once the reports are in and the work after them has ended. */
const reported = (target: Target) =>
  vi.waitFor(
    async () => {
      const thread = await read(jay, target);
      expect(thread.events.map(({ kind }) => kind)).toContain("results");
      expect(thread.run.status).toBe("complete");
      return thread;
    },
    { timeout: 15_000, interval: 100 },
  );

it("a task runs with the skills of the called agent, and a chosen one stays with its message", async () => {
  const [ours, theirs, chosen, tag] = [unique(), unique(), unique(), unique()];
  const first = await addSkill(mira, workspaceId, ours);
  const second = await addSkill(mira, workspaceId, theirs, { body: "Their method" });
  const third = await addSkill(mira, workspaceId, chosen, { body: "Chosen method" });
  const finance = await addAgent(
    jay,
    workspaceId,
    model,
    [second.skillId],
    "private",
    "Finance " + tag,
  );
  const lead = await addAgent(jay, workspaceId, model, [first.skillId]);
  const task = `Figures ${tag}. ${script("Calls", load(theirs))}`;
  const question = `/${chosen} ${script("Calls", delegate(task, finance))}`;
  const thread = await reported(await ask(lead, question, [third.skillId]));

  const requests = requestsOf(`Figures ${tag}`).map((request) => JSON.stringify(request));
  const [asked, handedOver] = ["/" + chosen, `You are \\"Finance ${tag}\\"`].map((words) =>
    requests.filter((request) => request.includes(words)),
  );
  expect(asked?.[0]).toContain("Chosen method");
  expect(asked?.[0]).toContain(`- ${ours}: `);
  expect(asked?.[0]).not.toContain(`- ${theirs}: `);
  expect(handedOver).toHaveLength(2);
  for (const request of handedOver ?? []) {
    expect(request).toContain(`- ${theirs}: `);
    expect(request).not.toContain(`- ${ours}: `);
    expect(request).not.toContain(chosen);
  }
  const child = { workspaceId, conversationId: thread.tasks[0]?.conversationId ?? "" };
  const { events } = await read(jay, child);
  expect(events[1]).toMatchObject({
    lookups: [{ kind: "skill", skill: { id: second.skillId, version: 1 } }],
  });
  expect(events.at(-1)).toMatchObject({ text: expect.stringContaining("Their method") });
});

it("a run that reports wake has the skills its request started with, in the same versions", async () => {
  const [name, listed, tag] = [unique(), unique(), unique()];
  // Jay has one of the same name, and chose the other.
  await addSkill(jay, workspaceId, name, {
    audience: { kind: "mine" },
    files: { "a.md": "Jay's file" },
  });
  const team = await addSkill(mira, workspaceId, name, { files: { "a.md": "The team's file" } });
  const on = await addSkill(mira, workspaceId, listed, { body: "First method" });
  const agentId = await addAgent(jay, workspaceId, model, [on.skillId]);
  const question = [
    `Show tools for ${tag}. ${script("Calls", delegate("Wait 1500"))}`,
    script("Then", load(name, "a.md"), load(listed)),
  ].join("\n");
  await holdDeliveries();
  let target: Target;
  try {
    target = await ask(agentId, question, [team.skillId]);
    await untilRun(jay, target, "complete");
    await edit(mira, on, "Second method");
    await mira.ask(api.skills.archive, team, null);
    // What someone writes next is a request of its own, and it ends before the reports arrive.
    const next = `Next ${tag}. ${script("Calls", load(listed))}`;
    await jay.ask(api.conversations.say, target, {
      id: randomUUID(),
      text: next,
      files: [],
      skills: [],
    });
    const { events } = await untilRun(jay, target, "complete");
    expect(events.at(-1)).toMatchObject({ text: expect.stringContaining("Second method") });
  } finally {
    await releaseDeliveries();
  }

  const thread = await reported(target);
  expect(thread.earlier).toHaveLength(2);
  expect(thread.events.at(-1)).toMatchObject({ text: expect.stringContaining("The team's file") });
  expect(thread.events.at(-1)).toMatchObject({ text: expect.stringContaining("First method") });
  const lists = listOf(tag);
  expect(lists.at(-1)).toBe(lists[0]);
});

it("a copy of a private agent has the Mine skill of its person, and one of a public agent the team's", async () => {
  const name = unique();
  await addSkill(jay, workspaceId, name, { audience: { kind: "mine" }, body: "By Jay" });
  const { skillId } = await addSkill(mira, workspaceId, name, { body: "By the team" });
  for (const [kind, text] of [
    ["private", "By Jay"],
    ["public", "By the team"],
  ] as const) {
    const agentId = await addAgent(jay, workspaceId, model, [skillId], kind);
    const target = await ask(agentId, script("Calls", delegate(script("Calls", load(name)))));
    const thread = await reported(target);
    const child = { workspaceId, conversationId: thread.tasks[0]?.conversationId ?? "" };
    const { events } = await read(jay, child);
    expect(events.at(-1)).toMatchObject({ text: expect.stringContaining(text) });
  }
});

it("one message hands over with @ and starts a skill with /, also as a follow-up", async () => {
  const [name, tag] = [unique(), unique()];
  const { skillId } = await addSkill(mira, workspaceId, name, { body: "Chosen method" });
  const finance = await addAgent(jay, workspaceId, model, [], "private", "Finance " + tag);
  const lead = await addAgent(jay, workspaceId, model);
  const mention = { kind: "agent" as const, id: finance };
  const said = { delegateTo: finance, files: [], skills: [{ id: skillId, name, version: 1 }] };

  const look = script("Calls", delegate("Look", finance));
  const question = `@Finance ${tag} /${name} for June. ${look}`;
  const target = await ask(lead, question, [skillId], mention);
  const thread = await reported(target);
  expect(thread.events[0]).toMatchObject({ kind: "question", text: question, ...said });
  expect(thread.tasks.map(({ agent }) => agent.name)).toContain(`Finance ${tag}`);
  const [request] = requestsOf(`/${name} for June`);
  const content = String(request?.messages.at(-1)?.content);
  expect(content).toContain(`agent ID ${finance}`);
  expect(content).toContain("Chosen method");
  for (const { conversationId } of thread.tasks) {
    const child = await read(jay, { workspaceId, conversationId: conversationId ?? "" });
    expect(JSON.stringify(child.events)).not.toContain(name);
  }

  const text = `@Finance ${tag} /${name} for July`;
  await jay.ask(api.conversations.say, target, {
    id: randomUUID(),
    text,
    files: [],
    skills: [skillId],
    mention,
  });
  const { events } = await untilRun(jay, target, "complete");
  expect(events.find((event) => "text" in event && event.text === text)).toMatchObject(said);
});

import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { AskModel } from "@company/shared";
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
let model: AskModel;

beforeAll(async () => {
  ({ mira, jay, workspaceId, model } = await skillTeam("teammate"));
  await work();
});

const ask = async (agentId: string, question: string, skills: Array<string> = []) => {
  const target = { workspaceId, conversationId: randomUUID() };
  await jay.ask(endpoints.ask, target, { agentId, shared: false, question, skills });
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
    const say = { id: randomUUID(), text: `/${name} ${tag}`, skills: [skill.skillId] };
    await mira.ask(endpoints.archiveSkill, skill, null);
    await expect(outcome(jay.call(endpoints.say, target, say))).resolves.toEqual(
      problem(409, "skill_gone"),
    );
    expect((await threadOf(jay, target)).place).toEqual(place);

    await mira.ask(endpoints.unarchiveSkill, skill, null);
    await jay.ask(endpoints.say, target, say);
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
  await jay.ask(endpoints.setAgentTool, tool, { rule: "ask", base: "on" });
  const asking = await ask(agentId, `/${name} for July`, [skillId]);
  expect((await threadOf(jay, asking)).place).toEqual({ kind: "active" });
  await expect(onlyCard(asking, jay)).resolves.toMatchObject({
    title: "Settle a thread",
    state: "open",
  });
});

import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { Allowance, CreateAgentInput, DecideInput, ToolRule } from "@company/shared";
import { beforeAll, expect, vi } from "vite-plus/test";
import {
  found,
  join,
  modelServer,
  person,
  pickModel,
  read,
  stored,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

/** Mira, Jay and a public agent whose model makes the calls that a message lists. */
export let owner: Person;
export let jay: Person;
beforeAll(async () => {
  [owner, jay] = await Promise.all([person("Mira"), person("Jay")]);
  await work();
  await work();
});

export async function team() {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, jay);
  const model = await pickModel(owner, workspaceId, "teammate");
  const create = async (
    name: string,
    access: CreateAgentInput["access"] = { kind: "public", reads: [], edits: [] },
    who = owner,
  ) => {
    const agentId = randomUUID();
    await who.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      { name, access, face: "📊", instructions: "Prepare the report.", model },
    );
    return agentId;
  };
  const agentId = await create("Research");
  const ask = async (question: string, agent = agentId, who = owner, shared = true) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await who.ask(endpoints.ask, target, { question, agentId: agent, shared });
    return target;
  };
  const setRule = (rule: ToolRule, base: ToolRule = "on", agent = agentId, tool = "delegate") =>
    owner.ask(endpoints.setAgentTool, { workspaceId, agentId: agent, tool }, { rule, base });
  return { workspaceId, agentId, ask, create, setRule };
}

export const delegate = (task: string, agentId?: string) => ({
  name: "delegate",
  input: { tasks: [{ title: "Figures", task, agentId }] },
});
export const askPerson = (...questions: Array<{ question: string; choices: Array<string> }>) => ({
  name: "ask_person",
  input: { questions },
});
export const MONTH = { question: "Which month?", choices: ["May", "June"] };
export const calls = (...tools: Array<{ name: string; input: object }>) =>
  "Calls: " + JSON.stringify(tools);

/** The cards of a thread once nothing in it runs. */
export async function cards(target: Target, count = 1, who = owner) {
  const { requests } = await untilRun(who, target, "complete");
  expect(requests).toHaveLength(count);
  return requests;
}
export async function onlyCard(target: Target, who = owner) {
  const [card] = await cards(target, 1, who);
  if (!card) {
    throw new Error("There is no card");
  }
  return card;
}

type Card = { id: string; conversationId: string };
export const decide = (
  who: Person,
  { workspaceId }: Target,
  { id }: Pick<Card, "id">,
  input: DecideInput,
) => who.ask(endpoints.decide, { workspaceId, requestId: id }, input);
export const allow = (
  who: Person,
  target: Target,
  card: Pick<Card, "id">,
  allowance: Allowance = "once",
) =>
  decide(
    who,
    target,
    card,
    allowance === "thread"
      ? { decision: "allow", allowance, conversationId: target.conversationId }
      : { decision: "allow", allowance },
  );
export const askAgain = (who: Person, { workspaceId }: Target, { id }: Pick<Card, "id">) =>
  who.ask(endpoints.askAgain, { workspaceId, requestId: id }, null);

/** Waits for the answer that uses what came back. */
export const untilSaid = (target: Target, text: string, who = owner) =>
  vi.waitFor(
    async () => {
      const thread = await read(who, target);
      expect(thread.events.some((it) => it.kind === "step" && it.text.includes(text))).toBe(true);
      expect(thread.run.status).toBe("complete");
      return thread;
    },
    { timeout: 15_000, interval: 100 },
  );

export const made = async (workspaceId: string) =>
  (await stored(workspaceId)).log.filter(({ kind }) => kind === "made");

/**
 * Lets a run wait inside its model request until `release`: the next one whose messages contain
 * `words` and end with a message of this role. A run of an earlier test can still be under way.
 */
export async function holdAnswer(words: string, after: "tool" | "user" = "user") {
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  modelServer.holdNext(
    ({ messages }) => messages.at(-1)?.role === after && JSON.stringify(messages).includes(words),
    () => {
      entered.resolve();
      return released.promise;
    },
  );
  return { entered: entered.promise, release: released.resolve };
}

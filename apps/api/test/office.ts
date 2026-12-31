import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { api, endpoints } from "@company/shared";
import type { AgentAccess } from "@company/shared";
import { expect } from "vite-plus/test";
import { connectModels, found, join, person, read, startApp, work } from "./harness.ts";

const { TASKS_MODEL = "", TASKS_KEY_FILE } = process.env;
/** Where the real model is. Without it, the jobs do not run. */
export const { TASKS_ADDRESS } = process.env;

/** A team of three and an agent on the real model. */
export async function office() {
  const address = TASKS_ADDRESS ?? "";
  const options = { privateModelOrigins: [new URL(address).origin] };
  const owner = await person("Mira", startApp(options));
  const [ana, ben] = [await person("Ana Rivera"), await person("Ben Fox")];
  await work(options);
  const workspaceId = await found(owner);
  await join(owner, workspaceId, ana);
  await join(owner, workspaceId, ben);
  await owner.ask(
    endpoints.editWorkspace,
    { workspaceId },
    { name: "Forma", timeZone: "Europe/Vienna", issuePrefix: "FOR" },
  );
  const model = {
    connectionId: await connectModels(owner, workspaceId, {
      address,
      key: TASKS_KEY_FILE ? readFileSync(TASKS_KEY_FILE, "utf8").trim() : null,
      models: [TASKS_MODEL],
    }),
    model: TASKS_MODEL,
  };
  const create = async (name: string, access: AgentAccess) => {
    const id = randomUUID();
    await owner.ask(
      endpoints.createAgent,
      { workspaceId, agentId: id },
      {
        name,
        face: "📊",
        instructions: "Help the team with everyday work. Answer briefly.",
        model,
        skillIds: [],
        access,
      },
    );
    return id;
  };
  const agentId = await create("Office", { kind: "public", reads: [], edits: [] });
  /** Waits for the work in a thread, prints what the agent did and returns its answer. */
  const done = async (conversationId: string, question: string) => {
    const target = { workspaceId, conversationId };
    let thread = await read(owner, target);
    while (["queued", "running"].includes(thread.run.status)) {
      await sleep(500);
      thread = await read(owner, target);
    }
    const answer = thread.events.findLast((it) => it.kind === "step")?.text ?? "";
    console.info(
      JSON.stringify({
        question,
        looked: thread.events.flatMap((it) => (it.kind === "step" ? it.lookups : [])),
        changed: thread.events.flatMap((it) => (it.kind === "result" ? [it.change] : [])),
        answer,
        cards: thread.requests.map(({ title }) => title),
        reason: thread.run.reason,
      }),
    );
    expect.soft(thread.run.status).toBe("complete");
    return answer;
  };
  const ask = async (question: string) => {
    const conversationId = randomUUID();
    await owner.ask(
      endpoints.ask,
      { workspaceId, conversationId },
      { question, agentId, shared: true, files: [], skills: [] },
    );
    return done(conversationId, question);
  };
  const issue = (number: number) =>
    owner.ask(api.issues.read, { workspaceId, number: String(number) }, null);
  return { owner, ana, ben, workspaceId, agentId, create, ask, done, issue };
}

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { api, endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { connectModels, found, person, read, startApp, work } from "./harness.ts";

const { TASKS_ADDRESS, TASKS_MODEL = "", TASKS_KEY_FILE } = process.env;
const jobs = [
  "Write a short subject line for an invitation to Friday's office lunch.",
  "Summarize in one sentence. We moved to floor 3 in June and the old floor is now closed.",
  "Change this to the past tense. We ship the sample.",
  "List two sensible agenda items for an office move.",
  "How many pencils remain if we start with 14 and use 3?",
  "Translate 'see you tomorrow' into German.",
  "For the order record, extract the tracking code only. Sent on May 3 under CN405.",
  "Write a friendly reminder to return a borrowed notebook.",
  "@Finance Check our balance if sales are 280 and expenses are 120.",
  "@Finance Add a 10% tip to a lunch bill of 50 and return the total.",
];

/** Costs money, unless the model is on this computer. Inspect the answers and judge every hand-off. */
it.runIf(TASKS_ADDRESS)("tries ten tasks with a real model", { timeout: 900_000 }, async () => {
  const address = TASKS_ADDRESS ?? "";
  const options = { privateModelOrigins: [new URL(address).origin] };
  const owner = await person("Mira", startApp(options));
  await work(options);
  const workspaceId = await found(owner);
  const connectionId = await connectModels(owner, workspaceId, {
    address,
    key: TASKS_KEY_FILE ? readFileSync(TASKS_KEY_FILE, "utf8").trim() : null,
    models: [TASKS_MODEL],
  });
  const make = async (name: string, instructions: string) => {
    const agentId = randomUUID();
    await owner.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name,
        face: "📊",
        instructions: instructions + " Reply in one short sentence.",
        model: { connectionId, model: TASKS_MODEL },
        skillIds: [],
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    return agentId;
  };
  const agentId = await make("Office", "Help the office with everyday work.");
  const finance = await make("Finance", "Check expense reports and sales figures.");
  for (const question of jobs) {
    const target = { workspaceId, conversationId: randomUUID() };
    let thread = await owner.ask(endpoints.ask, target, {
      question,
      agentId,
      shared: true,
      files: [],
      skills: [],
      ...(question.startsWith("@") && { mention: { kind: "agent", id: finance } }),
    });
    while (
      thread.run.status === "queued" ||
      thread.run.status === "running" ||
      thread.tasks.some((it) => it.open && it.state !== "waiting")
    ) {
      await sleep(500);
      thread = await read(owner, target);
    }
    console.info(
      JSON.stringify({
        question,
        tasks: thread.tasks.map((it) => it.title),
        answer: thread.events.findLast((it) => it.kind === "step")?.text,
        reason: thread.run.reason,
      }),
    );
    expect.soft(thread.run.status).toBe("complete");
  }
});

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import type { CreateIssueInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addIssue, connectModels, found, join, person, read, startApp, work } from "./harness.ts";

const { TASKS_ADDRESS, TASKS_MODEL = "", TASKS_KEY_FILE } = process.env;
const jobs = [
  "Which of our issues is about customers who cannot pay?",
  "What is still missing for FOR-2, and who works on it?",
  "Please create an issue: Ben orders new chairs by 15 January 2027, high priority.",
  "Set FOR-1 to in review and give it to Ana.",
  "The trade fair is on 9 March now, not on 2 March. Correct that in FOR-2.",
];

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)(
  "does five jobs with issues and a real model",
  { timeout: 600_000 },
  async () => {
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
    const issues: Array<Partial<CreateIssueInput>> = [
      {
        title: "Checkout rejects cards",
        body: "Since Monday the checkout declines every card from abroad.",
        priority: "urgent",
      },
      {
        title: "Book the stand for the trade fair",
        body: "The trade fair is on 2 March.\n\n- [x] Choose a stand\n- [ ] Pay the deposit\n- [ ] Order the banner",
        assigneeId: ben.id,
        status: "in_progress",
      },
      { title: "New logo for the newsletter", body: "The old one is too wide on phones." },
    ];
    for (const input of issues) {
      await addIssue(owner, workspaceId, input);
    }
    const model = {
      connectionId: await connectModels(owner, workspaceId, {
        address,
        key: TASKS_KEY_FILE ? readFileSync(TASKS_KEY_FILE, "utf8").trim() : null,
        models: [TASKS_MODEL],
      }),
      model: TASKS_MODEL,
    };
    const agentId = randomUUID();
    await owner.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        name: "Office",
        face: "📊",
        instructions: "Help the team with everyday work. Answer briefly.",
        model,
        skillIds: [],
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    for (const question of jobs) {
      const target = { workspaceId, conversationId: randomUUID() };
      let thread = await owner.ask(endpoints.ask, target, {
        question,
        agentId,
        shared: true,
        files: [],
        skills: [],
      });
      while (["queued", "running"].includes(thread.run.status)) {
        await sleep(500);
        thread = await read(owner, target);
      }
      console.info(
        JSON.stringify({
          question,
          looked: thread.events.flatMap((it) => (it.kind === "step" ? it.lookups : [])),
          changed: thread.events.flatMap((it) => (it.kind === "result" ? [it.change] : [])),
          answer: thread.events.findLast((it) => it.kind === "step")?.text,
          cards: thread.requests.map(({ title }) => title),
          reason: thread.run.reason,
        }),
      );
      expect.soft(thread.run.status).toBe("complete");
    }
    const { issues: left } = await owner.ask(endpoints.issues, { workspaceId }, { since: null });
    for (const { number } of left) {
      const issue = await owner.ask(endpoints.issue, { workspaceId, number: String(number) }, null);
      const { title, status, priority, assignee, dueOn, body } = issue;
      console.info(
        JSON.stringify({ number, title, status, priority, assignee: assignee?.name, dueOn, body }),
      );
    }
  },
);

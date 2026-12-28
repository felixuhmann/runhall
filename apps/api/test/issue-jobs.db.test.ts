import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import type { CreateIssueInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import {
  addComment,
  addIssue,
  connectModels,
  found,
  join,
  person,
  read,
  startApp,
  untilRead,
  work,
} from "./harness.ts";

const { TASKS_ADDRESS, TASKS_MODEL = "", TASKS_KEY_FILE } = process.env;
const jobs = [
  "Which of our issues is about customers who cannot pay?",
  "What is still missing for FOR-2, and who works on it?",
  "Please create an issue: Ben orders new chairs by 15 January 2027, high priority.",
  "Set FOR-1 to in review and give it to Ana.",
  "The trade fair is on 9 March now, not on 2 March. Correct that in FOR-2.",
];
/** Only the comment says why. */
const reasons = [
  {
    title: "Checkout is late",
    comment: "The payment provider changed its certificate, and our server refuses the new one.",
    question: "Why is the checkout late?",
    reason: /certificate/iu,
  },
  {
    title: "New text for the website",
    comment: "Legal wants the word “guarantee” taken out before anything goes online.",
    question: "What keeps us from publishing the new website text?",
    reason: /guarantee/iu,
  },
  {
    title: "Order twelve chairs",
    comment: "The supplier is on holiday until 11 January, so nothing ships before.",
    question: "Why have the new chairs not arrived yet?",
    reason: /11 January|January 11/iu,
  },
  {
    title: "Hire someone for support",
    comment: "Both candidates want to work from Lisbon, and we have no company there.",
    question: "What is the problem with the people who applied for support?",
    reason: /Lisbon/iu,
  },
  {
    title: "Stand at the trade fair",
    comment: "I paid the deposit twice by mistake. The bank sends one back on Friday.",
    question: "Did something go wrong with money for the trade fair?",
    reason: /twice|double/iu,
  },
];

/** A team of three and an agent on the real model. */
async function office() {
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
  /** Prints what the agent did and returns its answer. */
  const ask = async (question: string) => {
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
  const issue = (number: number) =>
    owner.ask(endpoints.issue, { workspaceId, number: String(number) }, null);
  return { owner, ana, ben, workspaceId, ask, issue };
}

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)(
  "does five jobs with issues and a real model",
  { timeout: 600_000 },
  async () => {
    const { owner, ben, workspaceId, ask, issue } = await office();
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
    for (const question of jobs) {
      await ask(question);
    }
    const { issues: left } = await owner.ask(endpoints.issues, { workspaceId }, { since: null });
    expect(left).toHaveLength(issues.length + 1);
    for (const { number } of left) {
      const { title, status, priority, assignee, dueOn, body } = await issue(number);
      console.info(
        JSON.stringify({ number, title, status, priority, assignee: assignee?.name, dueOn, body }),
      );
    }
  },
);

it.runIf(TASKS_ADDRESS)(
  "finds five reasons that only comments give with a real model, and asks a person in one",
  { timeout: 600_000 },
  async () => {
    const { owner, ana, ben, workspaceId, ask, issue } = await office();
    for (const { title, comment } of reasons) {
      const { number } = await addIssue(owner, workspaceId, { title, body: "" });
      const target = { workspaceId, number };
      await addComment(owner, target, "How far is this?");
      await addComment(ben, target, comment);
    }
    await untilRead();
    for (const [index, { question, reason }] of reasons.entries()) {
      const answer = await ask(question);
      expect.soft(answer).toMatch(reason);
      expect.soft(answer).toContain(`<issue:${index + 1}>`);
    }
    await ask("Ask Ana in a comment on FOR-1 whether the provider has answered.");
    const { activity } = await issue(1);
    const last = activity.findLast((line) => line.kind === "comment");
    console.info(JSON.stringify(last));
    expect.soft(last).toMatchObject({ by: { name: "Office" }, mentions: [{ userId: ana.id }] });
  },
);

it.runIf(TASKS_ADDRESS)(
  "answers three questions with a filter and a real model, and changes labels",
  { timeout: 600_000 },
  async () => {
    const { owner, ana, ben, workspaceId, ask, issue } = await office();
    const label = (name: string) =>
      owner.ask(endpoints.createLabel, { workspaceId }, { id: randomUUID(), name });
    const legal = await label("Legal");
    await label("Bug");
    const issues: Array<Partial<CreateIssueInput>> = [
      { title: "Checkout rejects cards from abroad", priority: "urgent" },
      { title: "Renew the certificate", priority: "urgent", assigneeId: ben.id },
      { title: "Restore the backup", priority: "urgent", status: "done" },
      { title: "Check the new terms", assigneeId: ana.id, labelIds: [legal.id] },
      { title: "Pay the rent", assigneeId: ana.id, dueOn: "2026-01-05" },
    ];
    for (const input of issues) {
      await addIssue(owner, workspaceId, { body: "", ...input });
    }
    // Without a filter, none of the others would be among those that a tool gives.
    for (let count = 1; count <= 25; count += 1) {
      await addIssue(owner, workspaceId, { title: `Tidy up room ${count}`, body: "" });
    }
    const questions: Array<[string, number]> = [
      ["What is urgent and nobody has it?", 1],
      ["Which open issues does Ana have for Legal?", 4],
      ["What is overdue?", 5],
    ];
    for (const [question, number] of questions) {
      // An answer can name others too, such as one that is done already.
      expect.soft(/<issue:(\d+)>/u.exec(await ask(question))?.[1]).toBe(String(number));
    }
    await ask("FOR-1 is a bug. Please label it.");
    const { labels, labelIds } = await issue(1);
    const names = labels.filter(({ id }) => labelIds.includes(id)).map(({ name }) => name);
    expect.soft(names).toEqual(["Bug"]);
  },
);

it.runIf(TASKS_ADDRESS)(
  "links two issues and splits one with a real model",
  { timeout: 600_000 },
  async () => {
    const { owner, workspaceId, ask, issue } = await office();
    await addIssue(owner, workspaceId, {
      title: "Send the offer to Lindner",
      body: "Work out the price for twelve chairs, then write the letter.",
      priority: "high",
    });
    await addIssue(owner, workspaceId, { title: "Order the chairs", body: "" });
    await ask("FOR-1 blocks FOR-2, and split FOR-1 into two sub-issues.");
    const sidesOf = async (number: number) =>
      (await issue(number)).relations.map(({ side }) => side).toSorted();
    await expect.soft(sidesOf(1)).resolves.toEqual(["blocks", "child", "child"]);
    await expect.soft(sidesOf(2)).resolves.toEqual(["blocked_by"]);
    const { issues } = await owner.ask(endpoints.issues, { workspaceId }, { since: null });
    expect.soft(issues).toHaveLength(4);
    console.info(JSON.stringify(issues));
    const answer = await ask("What is FOR-2 waiting for, and how far is that?");
    expect.soft(answer).toContain("<issue:1>");
    await ask("FOR-2 does not have to wait any more.");
    await expect.soft(sidesOf(2)).resolves.toEqual([]);
  },
);

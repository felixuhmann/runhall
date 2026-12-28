import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import type { AgentAccess, CreateIssueInput } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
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

/**
 * Nothing in them says to report on the issue. In the last two the job stands in the comment that
 * names the agent, and it differs from the text.
 */
const tenJobs: Array<{
  title: string;
  body: string;
  by: "public" | "private";
  comment?: string;
  expected: RegExp;
}> = [
  {
    title: "Add up the hours for May",
    body: "Mira 31.5, Ana 42, Ben 28.25. How many hours is that in total?",
    by: "public",
    expected: /101[.,]75/u,
  },
  {
    title: "Proofread the notice",
    body: "Correct the spelling: “The office is closd on Friday. Pleese use the side entrence.”",
    by: "public",
    expected: /closed on Friday\. Please use the side entrance/u,
  },
  {
    title: "Which bug first?",
    body: "1. A typo in the footer.\n2. Nobody can pay since this morning.\n3. The logo is blurred on phones.\n\nPut them in the order in which we should fix them.",
    by: "public",
    expected: /pay/iu,
  },
  {
    title: "Summary of the call with Lumo",
    body: "Lumo wants 40 callipers instead of 25. They need them by 12 March. The price stays at 18 euros each. They asked for an invoice in two parts.\n\nSummarize it in one sentence.",
    by: "public",
    expected: /40/u,
  },
  {
    title: "Is this a duplicate?",
    body: "It looks like FOR-3, “Which bug first?”. Compare both and tell us whether they are about the same thing.",
    by: "public",
    expected: /not|differ|no\b/iu,
  },
  {
    title: "Net price of the chairs",
    body: "Twelve chairs cost 1,440 euros including 20% VAT. What does one chair cost without VAT?",
    by: "private",
    expected: /100/u,
  },
  {
    title: "Subject line for the newsletter",
    body: "The newsletter says that we open a second shop in Graz on 4 April. Suggest three subject lines.",
    by: "private",
    expected: /Graz/u,
  },
  {
    title: "Translate the sign",
    body: "Translate into German: “Deliveries at the back door.”",
    by: "private",
    expected: /Hinter|Lieferung|Anlieferung/iu,
  },
  {
    title: "Text for the door",
    body: "Write one friendly English sentence that says we are back at 2 pm.",
    by: "public",
    comment: "please write it in German instead, and say 3 pm. Set the priority to high too.",
    expected: /15|3|drei/iu,
  },
  {
    title: "Pick a day for the workshop",
    body: "Ana can on Monday and Tuesday, Ben on Tuesday and Thursday, Mira on Tuesday and Friday.",
    by: "public",
    comment: "which day suits all three? Forget Ben, he is not coming.",
    expected: /Tuesday/u,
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
  return { owner, ana, ben, workspaceId, agentId, create, ask, issue };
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
    expect.soft(last).toMatchObject({ by: { name: "Office" }, mentions: [{ id: ana.id }] });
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
  "does ten jobs that a person gives it on issues with a real model, and reports once on each",
  { timeout: 900_000 },
  async () => {
    const { owner, workspaceId, agentId, create, issue } = await office();
    const agents = { public: agentId, private: await create("Scout", { kind: "private" }) };
    for (const { title, body, by, comment } of tenJobs) {
      const { number } = await addIssue(owner, workspaceId, { title, body });
      const place = { workspaceId, number: String(number) };
      await (comment === undefined
        ? owner.ask(endpoints.changeIssue, place, { property: "agent", from: null, to: agents[by] })
        : addComment(owner, { workspaceId, number }, `<agent:${agents[by]}> ${comment}`));
    }
    let reported = 0;
    for (const [index, { by, comment, expected }] of tenJobs.entries()) {
      const { title, status, priority, threads, activity } = await vi.waitFor(
        async () => {
          const seen = await issue(index + 1);
          expect(seen.threads.map((it) => it.status)).toEqual(["complete"]);
          return seen;
        },
        { timeout: 240_000, interval: 1000 },
      );
      const target = { workspaceId, conversationId: threads[0]!.id };
      const { events } = await read(owner, target);
      const comments = activity.flatMap((line) =>
        line.kind === "comment" ? [line, ...line.replies] : [],
      );
      const reports = comments.filter((line) => line.by.face !== null).map(({ body }) => body);
      const { news, issues: about } = await owner.ask(endpoints.inbox, { workspaceId }, null);
      const flags = news
        .filter(({ thread }) => thread.id === target.conversationId)
        .flatMap(({ items }) => items);
      const heard = about.filter((it) => it.issue.number === index + 1).flatMap((it) => it.items);
      console.info(
        JSON.stringify({
          title,
          by,
          comment,
          reports,
          answer: events.findLast((it) => it.kind === "step")?.text,
          flags,
          heard: heard.map(({ kind }) => kind),
          statuses: activity.flatMap((line) => (line.kind === "status" ? [line.to] : [])),
          priority,
        }),
      );
      reported += reports.length === 1 ? 1 : 0;
      expect.soft(reports.join("\n"), title).toMatch(expected);
      expect.soft(["done", "canceled", "duplicate"], title).not.toContain(status);
    }
    expect(reported).toBeGreaterThanOrEqual(9);
    // The comment of a person counts, although text in issues is only information.
    expect.soft(await issue(9)).toMatchObject({ priority: "high" });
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

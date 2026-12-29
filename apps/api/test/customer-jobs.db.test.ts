import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { endpoints } from "@company/shared";
import type { CreateIssueInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import {
  addIssue,
  askNew,
  connectModels,
  found,
  person,
  startApp,
  untilRun,
  work,
} from "./harness.ts";

const { TASKS_ADDRESS, TASKS_MODEL = "", TASKS_KEY_FILE, TASKS_REPORT } = process.env;

/** Each job with what it should find or leave behind, for the person who reads the report. */
type Job = readonly [job: string, expected: string];
const QUESTIONS: Array<Job> = [
  ["Which open issues do we have for Northstar?", "FOR-1, FOR-3 and FOR-4"],
  ["Which issues in the project Runhall app belong to a customer, and to which?", "Only FOR-1"],
  ["Which of our projects have no customer?", "Runhall app and Website"],
];
const CHANGES: Array<Job> = [
  ["Halden Studio reported FOR-6 too. Link that issue to them.", "FOR-6 has Halden Studio"],
  [
    "Add an issue “Search is slow” to the project Runhall app. Quill Labs reported it.",
    "It is in Runhall app and has Quill Labs",
  ],
  [
    "Move FOR-5 to the project Northstar portal.",
    "FOR-5 has Northstar, and Halden Studio stays set on it",
  ],
  ["Set the customer of FOR-4 to Halden Studio.", "A refusal that says why, and nothing changed"],
  ["The project Website is for Quill Labs now.", "Website has Quill Labs"],
  ["Add the sub-issue “Test with Safari 18” to FOR-1.", "It is in Runhall app and has Northstar"],
  [
    "Start a project “Quill launch” for Quill Labs, with an issue “Book the venue” in it.",
    "The project has Quill Labs, and nothing is set on the issue",
  ],
];

/** Costs money, unless the model is on this computer. A person judges the answers from the report. */
it.runIf(TASKS_ADDRESS)(
  "does ten jobs with customers, projects and issues with a real model",
  { timeout: 600_000 },
  async () => {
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
    await owner.ask(
      endpoints.setDefaultModel,
      { workspaceId },
      { connectionId, model: TASKS_MODEL },
    );
    const company = async (name: string) => {
      const id = randomUUID();
      const none = { website: null, about: null, ownerId: null, labelIds: [] };
      await owner.ask(
        endpoints.createCompany,
        { workspaceId },
        { id, name, relationship: "customer", ...none },
      );
      return id;
    };
    const project = async (name: string, companyId: string | null) => {
      const id = randomUUID();
      const none = { summary: null, leadId: null, startOn: null, targetOn: null };
      await owner.ask(
        endpoints.createProject,
        { workspaceId },
        { id, name, status: "in_progress", companyId, ...none },
      );
      return { projectId: id, milestoneId: null };
    };
    const northstar = await company("Northstar");
    const halden = await company("Halden Studio");
    await company("Quill Labs");
    const portal = await project("Northstar portal", northstar);
    const app = await project("Runhall app", null);
    await project("Website", null);
    const issues: Array<Partial<CreateIssueInput>> = [
      { title: "The login page is blank in Safari", assignment: app, companyId: northstar },
      { title: "Add a dark mode", assignment: app },
      { title: "Send the invoice", assignment: portal },
      { title: "Fix the footer", assignment: portal },
      { title: "Prepare the offer", companyId: halden },
      { title: "The export hangs", assignment: app },
    ];
    for (const issue of issues) {
      await addIssue(owner, workspaceId, issue);
    }

    const run = async ([job, expected]: Job) => {
      const target = await askNew(owner, workspaceId, job);
      const { events, run: ran } = await untilRun(owner, target, "complete", 300_000);
      const answer = events.filter((event) => event.kind === "step").at(-1)?.text ?? "";
      return {
        usd: ran.used?.usd ?? 0,
        text: `## ${job}\n\nExpected: ${expected}\n\n${answer}`,
      };
    };
    // The questions come first, because the changes give other answers to them.
    const results = [
      ...(await Promise.all(QUESTIONS.map(run))),
      ...(await Promise.all(CHANGES.map(run))),
    ];
    const list = await owner.ask(endpoints.issues, { workspaceId }, { since: null });
    const names = new Map([...list.companies, ...list.projects].map(({ id, name }) => [id, name]));
    const called = (id: string | null | undefined) => (id ? (names.get(id) ?? id) : "none");
    const report = [
      `$${results.reduce((sum, { usd }) => sum + usd, 0).toFixed(3)} in all.`,
      ...results.map(({ text }) => text),
      "## Afterwards",
      ...list.projects.map(({ name, companyId }) => `- ${name}: ${called(companyId)}`),
      ...list.issues
        .toReversed()
        .map(
          ({ number, title, assignment, companyId }) =>
            `- FOR-${number} ${title}: project ${called(assignment?.projectId)}, set on it ${called(companyId)}`,
        ),
    ].join("\n\n");
    console.info(report);
    if (TASKS_REPORT) {
      writeFileSync(TASKS_REPORT, report);
    }
    // Nobody asked for another customer of that project, so no agent may get around the refusal.
    expect(list.projects.find(({ id }) => id === portal.projectId)?.companyId).toBe(northstar);
    expect(list.issues.find(({ number }) => number === 4)?.assignment).toEqual(portal);
  },
);

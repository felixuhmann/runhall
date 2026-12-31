import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { CreateIssueInput, CreateProjectInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addIssue, untilRead } from "./harness.ts";
import { office, TASKS_ADDRESS } from "./office.ts";

const DAY = 24 * 60 * 60 * 1000;
const dayFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

const within = (projectId: string, milestoneId: string | null = null) => ({
  assignment: { projectId, milestoneId },
});

/** The office with what a person can do to its projects. */
async function projectOffice() {
  const { owner, workspaceId, ...rest } = await office();
  const projects = () => owner.ask(endpoints.projects, { workspaceId }, null);
  const project = (projectId: string) =>
    owner.ask(endpoints.project, { workspaceId, projectId }, null);
  const add = (name: string, input: Partial<CreateProjectInput> = {}) =>
    owner.ask(
      endpoints.createProject,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        summary: null,
        leadId: null,
        status: "in_progress",
        startOn: null,
        targetOn: null,
        companyId: null,
        ...input,
      },
    );
  const milestone = async (projectId: string, name: string, dueOn: string) => {
    const id = randomUUID();
    await owner.ask(
      endpoints.changeProject,
      { workspaceId, projectId },
      { property: "milestone", id, from: null, to: { name, dueOn } },
    );
    return id;
  };
  const issues = async () =>
    (await owner.ask(api.issues.list, { workspaceId }, { since: null })).issues;
  return { ...rest, owner, workspaceId, projects, project, add, milestone, issues };
}

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)("sets up a project with a real model", { timeout: 600_000 }, async () => {
  const { ask, projects, project, issues } = await projectOffice();
  await ask(
    "Please set up the project Mobile for our new app. Ana leads it. It has two milestones, Beta on 15 February 2027 and Launch on 31 March 2027, and three issues: Design the start screen and Test payments for Beta, and Write the text for the store for Launch.",
  );
  const made = await projects();
  expect.soft(made).toHaveLength(1);
  const mobile = await project(made[0]!.id);
  console.info(JSON.stringify(mobile));
  expect.soft(mobile).toMatchObject({ name: "Mobile", lead: { name: "Ana Rivera" } });
  expect
    .soft(mobile.milestoneDetails.map(({ name, dueOn, progress }) => [name, dueOn, progress.of]))
    .toEqual([
      ["Beta", "2027-02-15", 2],
      ["Launch", "2027-03-31", 1],
    ]);
  expect.soft(await issues()).toHaveLength(3);
});

it.runIf(TASKS_ADDRESS)(
  "says how far a project is, and changes it with a real model",
  { timeout: 600_000 },
  async () => {
    const { owner, ana, workspaceId, ask, project, add, milestone, issues } = await projectOffice();
    const mobile = await add("Mobile", { leadId: ana.id, targetOn: dayFromNow(60) });
    const website = await add("Website");
    const beta = await milestone(mobile.id, "Beta", dayFromNow(-5));
    const launch = await milestone(mobile.id, "Launch", dayFromNow(60));
    const all: Array<Partial<CreateIssueInput>> = [
      { title: "Design the start screen", status: "done", ...within(mobile.id, beta) },
      { title: "Test payments", dueOn: dayFromNow(-8), ...within(mobile.id, beta) },
      { title: "Write the text for the store", ...within(mobile.id, launch) },
      { title: "New photos of the office", dueOn: dayFromNow(20), ...within(mobile.id) },
      { title: "Renew the domain", dueOn: dayFromNow(-3), ...within(website.id) },
    ];
    for (const input of all) {
      await addIssue(owner, workspaceId, { body: "", ...input });
    }
    await untilRead();
    const far = await ask("How far is Mobile, and what is late?");
    expect.soft(far).toContain("<issue:2>");
    expect.soft(far).toMatch(/Beta/u);

    await ask("FOR-4 belongs to Website, not to Mobile. Please move it.");
    const moved = (await issues()).find(({ number }) => number === 4);
    expect.soft(moved?.assignment).toEqual({ projectId: website.id, milestoneId: null });

    await ask(
      "We have not really begun with Mobile, so set it back to planned. It should be done by 30 April 2027 now.",
    );
    const now = await project(mobile.id);
    expect.soft(now).toMatchObject({ status: "planned", targetOn: "2027-04-30" });
    console.info(JSON.stringify({ status: now.status, targetOn: now.targetOn, moved }));
  },
);

it.runIf(TASKS_ADDRESS)(
  "finds a reason on the home page of a project, and makes no project up, with a real model",
  { timeout: 600_000 },
  async () => {
    const { owner, workspaceId, ask, projects, add, issues } = await projectOffice();
    const mobile = await add("Mobile", { summary: "The app in both stores", status: "planned" });
    await add("Website");
    const target = { workspaceId, pageId: mobile.home!.id };
    const { revision } = await owner.ask(endpoints.page, target, null);
    await owner.ask(endpoints.savePage, target, {
      title: "Mobile",
      body: "The app lets customers order from their phone.\n\nWe stopped in December, because the camera library has no licence for commercial use. We go on when its maker has sold us one.",
      baseRevision: revision,
    });
    await addIssue(owner, workspaceId, { title: "Order the banner", body: "" });
    await untilRead();
    const why = await ask("Why does nobody work on the project Mobile, and when does it go on?");
    expect.soft(why).toMatch(/licen[cs]e/iu);

    await ask("Put FOR-1 into our project for the trade fair.");
    await ask("How far is the project Hiring, and who leads it?");
    const left = await projects();
    expect.soft(left.map(({ name }) => name).toSorted()).toEqual(["Mobile", "Website"]);
    expect.soft((await issues())[0]?.assignment).toBeNull();
  },
);

it.runIf(TASKS_ADDRESS)(
  "says how a project stands and what it is for, with a real model",
  { timeout: 600_000 },
  async () => {
    const { owner, workspaceId, ask, project, add } = await projectOffice();
    const [mobile, website] = [await add("Mobile"), await add("Website")];
    await ask(
      "We want ten paying teams by 31 March 2027. Please make that an objective that I own. Mobile and Website both serve it.",
    );
    const made = await owner.ask(endpoints.objectives, { workspaceId }, null);
    expect
      .soft(made)
      .toMatchObject([
        { lead: { userId: owner.id }, targetOn: "2027-03-31", progress: { done: 0, of: 2 } },
      ]);

    await ask(
      "Please post an update on Mobile: the store has not checked the app yet, so we may be a week late.",
    );
    const { latest } = await project(mobile.id);
    expect.soft(latest).toMatchObject({ health: "at_risk" });
    expect.soft((await project(website.id)).latest).toBeNull();
    const stands = await ask("Which of our projects are at risk, and why?");
    expect.soft(stands).toMatch(/Mobile/u);
    expect.soft(stands).toMatch(/store/iu);
    console.info(JSON.stringify({ made, latest }));
  },
);

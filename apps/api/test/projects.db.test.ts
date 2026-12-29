import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import type { Transaction } from "@company/db";
import { endpoints } from "@company/shared";
import type {
  Assignment,
  ChangeIssueInput,
  ChangeProjectInput,
  CreateIssueInput,
  CreateProjectInput,
  MilestoneInput,
  ProjectActivity,
} from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  addPage,
  DAY,
  db,
  found,
  join,
  outcome,
  person,
  problem,
  stored,
  trashedDaysAgo,
  unrestricted,
  untilBlocked,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  return workspaceId;
}

const draft = (input: Partial<CreateProjectInput> = {}): CreateProjectInput => ({
  id: randomUUID(),
  name: "Mobile launch",
  summary: null,
  leadId: null,
  status: "backlog",
  startOn: null,
  targetOn: null,
  companyId: null,
  ...input,
});
const send = (author: Person, workspaceId: string, input: CreateProjectInput) =>
  author.call(endpoints.createProject, { workspaceId }, input);
const add = (author: Person, workspaceId: string, input: Partial<CreateProjectInput> = {}) =>
  author.ask(endpoints.createProject, { workspaceId }, draft(input));
const read = (reader: Person, workspaceId: string, projectId: string) =>
  reader.ask(endpoints.project, { workspaceId, projectId }, null);
const change = (
  editor: Person,
  workspaceId: string,
  projectId: string,
  input: ChangeProjectInput,
) => editor.call(endpoints.changeProject, { workspaceId, projectId }, input);
const list = (reader: Person, workspaceId: string) =>
  reader.ask(endpoints.projects, { workspaceId }, null);
const trash = (editor: Person, workspaceId: string, projectId: string) =>
  editor.ask(endpoints.trashProject, { workspaceId, projectId }, null);
const restore = (editor: Person, workspaceId: string, projectId: string) =>
  editor.ask(endpoints.restoreProject, { workspaceId, projectId }, null);
const listPages = (reader: Person, workspaceId: string) =>
  reader.ask(endpoints.pages, { workspaceId }, null);
const said = (activity: Array<ProjectActivity>) =>
  activity.map(({ at: _, thread: _thread, by, ...line }) => ({ ...line, by: by.name }));
const milestone = (
  from: MilestoneInput | null,
  to: MilestoneInput | null,
  id: string = randomUUID(),
): Extract<ChangeProjectInput, { property: "milestone" }> => ({
  property: "milestone",
  id,
  from,
  to,
});
const status = (
  from: CreateProjectInput["status"],
  to: CreateProjectInput["status"],
): ChangeProjectInput => ({ property: "status", from, to });

/** Runs `during` while nobody else gets into the workspace, and lets go once this many wait. */
const holdWorkspace = <T>(
  workspaceId: string,
  during: (tx: Transaction) => Promise<{ waiting: T }>,
) =>
  inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
    return during(tx);
  });

const missing = problem(404, "not_found");
const refused = problem(409, "changed_elsewhere");

describe("one home", () => {
  it("makes one project and one page when the same request comes twice at once", async () => {
    const workspaceId = await team();
    const input = draft({ leadId: sam.id, summary: "The first app", targetOn: "2027-03-01" });
    const { waiting } = await holdWorkspace(workspaceId, async (tx) => {
      const both = Promise.all([send(ana, workspaceId, input), send(ana, workspaceId, input)]);
      await untilBlocked(tx, 2);
      return { waiting: both };
    });
    const [first, second] = await waiting;
    expect([first.status, second.status]).toEqual([200, 200]);
    const project = endpoints.createProject.output.parse(await first.json());
    await expect(second.json()).resolves.toEqual(project);
    expect(project).toMatchObject({
      id: input.id,
      name: "Mobile launch",
      summary: "The first app",
      lead: { userId: sam.id, name: "Sam" },
      status: "backlog",
      startOn: null,
      targetOn: "2027-03-01",
      issueCount: 0,
      links: [],
      home: { title: "Mobile launch" },
    });
    expect(said(project.activity)).toEqual([{ kind: "created", by: "Ana" }]);

    const pageId = project.home!.id;
    expect(pageId).not.toBe(input.id);
    const { pages, revisions } = await stored(workspaceId);
    expect(pages.map(({ id }) => id).toSorted()).toEqual([workspaceId, pageId].toSorted());
    expect(revisions.filter((revision) => revision.pageId === pageId)).toMatchObject([
      { number: 1, title: "Mobile launch", body: "", authorId: ana.id },
    ]);
    const page = await sam.ask(endpoints.page, { workspaceId, pageId }, null);
    expect(page).toMatchObject({
      parentId: null,
      access: { kind: "everyone" },
      projects: [{ id: input.id, name: "Mobile launch" }],
    });
  });

  it("gives a repeated request the project as it is now, whatever happened since", async () => {
    const workspaceId = await team();
    const input = draft({ leadId: sam.id });
    const { home } = await add(ana, workspaceId, input);
    await change(sam, workspaceId, input.id, {
      property: "name",
      from: "Mobile launch",
      to: "App",
    });
    await ana.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
    await ana.ask(endpoints.trashPage, { workspaceId, pageId: home!.id }, null);
    await expect(add(ana, workspaceId, input)).resolves.toMatchObject({
      name: "App",
      lead: null,
      home: null,
    });
    const taken = problem(409, "already_created");
    await trash(ana, workspaceId, input.id);
    await expect(outcome(send(ana, workspaceId, input))).resolves.toEqual(taken);
    await unrestricted((tx) =>
      tx.project.updateMany({
        where: { id: input.id },
        data: { trashedAt: new Date(Date.now() - 31 * DAY) },
      }),
    );
    await expect(outcome(send(ana, workspaceId, input))).resolves.toEqual(taken);
    expect((await stored(workspaceId)).pages).toHaveLength(2);
  });

  it("saves nothing when the lead is no member", async () => {
    const workspaceId = await team();
    const stranger = await person("Stranger");
    await expect(outcome(send(ana, workspaceId, draft({ leadId: stranger.id })))).resolves.toEqual(
      problem(400, "invalid"),
    );
    await expect(list(ana, workspaceId)).resolves.toEqual([]);
    expect((await stored(workspaceId)).pages).toHaveLength(1);
  });

  it("keeps the page and the project apart when one is moved, renamed or put in Trash", async () => {
    const workspaceId = await team();
    const { id, home } = await add(ana, workspaceId);
    const pageId = home!.id;
    const other = await addPage(ana, workspaceId, { title: "Plans" });
    await ana.ask(
      endpoints.movePage,
      { workspaceId, pageId },
      { parentId: other.id, afterId: null },
    );
    await sam.ask(
      endpoints.savePage,
      { workspaceId, pageId },
      { title: "About the app", body: "Hello.", baseRevision: 1 },
    );
    await expect(read(ana, workspaceId, id)).resolves.toMatchObject({
      name: "Mobile launch",
      home: { id: pageId, title: "About the app" },
    });
    await trash(ana, workspaceId, id);
    await expect(ana.ask(endpoints.page, { workspaceId, pageId }, null)).resolves.toMatchObject({
      parentId: other.id,
      body: "Hello.",
      projects: [],
    });
    await restore(ana, workspaceId, id);
    await ana.ask(endpoints.trashPage, { workspaceId, pageId }, null);
    await expect(read(ana, workspaceId, id)).resolves.toMatchObject({ home: null, links: [] });
    await ana.ask(endpoints.restorePage, { workspaceId, pageId }, null);
    await expect(read(ana, workspaceId, id)).resolves.toMatchObject({ home: { id: pageId } });
  });
});

const link = (pageId: string): ChangeProjectInput => ({
  property: "link",
  to: { kind: "page", pageId },
});

const web = (url: string, title = "Plan"): ChangeProjectInput => ({
  property: "link",
  to: { kind: "web", url, title },
});

describe("a link", () => {
  it("says nothing of a page to someone who cannot open it", async () => {
    const workspaceId = await team();
    const { id, home } = await add(ana, workspaceId);
    const secret = await addPage(ana, workspaceId, {
      title: "Finance",
      access: { kind: "selected", readerIds: [], roleIds: [] },
    });
    const open = await addPage(ana, workspaceId, { title: "Open" });
    for (const input of [link(secret.id), link(open.id), web("https://example.com")]) {
      expect((await change(ana, workspaceId, id, input)).status).toBe(200);
    }
    const shown = await read(ana, workspaceId, id);
    expect(shown.links.map(({ title }) => title)).toEqual(["Finance", "Open", "Plan"]);
    expect(said(shown.activity)).toEqual([{ kind: "created", by: "Ana" }]);

    const forSam = await sam.call(endpoints.project, { workspaceId, projectId: id }, null);
    const text = await forSam.text();
    expect(endpoints.project.output.parse(JSON.parse(text))).toEqual({
      ...shown,
      links: shown.links.filter(({ title }) => title !== "Finance"),
    });
    for (const hidden of ["Finance", secret.id, shown.links[0]!.id]) {
      expect(text).not.toContain(hidden);
    }
    await expect(outcome(change(sam, workspaceId, id, link(secret.id)))).resolves.toEqual(
      problem(400, "invalid"),
    );
    // Removing what he cannot see looks as if it was never there, and it stays.
    const unlink = { property: "unlink", id: shown.links[0]!.id } as const;
    expect((await change(sam, workspaceId, id, unlink)).status).toBe(200);
    expect((await read(ana, workspaceId, id)).links).toHaveLength(3);

    const restrict = {
      access: { kind: "selected" as const, readerIds: [], roleIds: [] },
      base: { kind: "everyone" as const },
    };
    await ana.ask(endpoints.setPageAccess, { workspaceId, pageId: home!.id }, restrict);
    expect((await read(sam, workspaceId, id)).home).toBeNull();
    expect((await read(ana, workspaceId, id)).home).toEqual(home);
  });

  it("is there once, and its page outlives it", async () => {
    const workspaceId = await team();
    const { id, home } = await add(ana, workspaceId);
    const page = await addPage(ana, workspaceId, { title: "Notes" });
    for (const input of [
      link(page.id),
      link(page.id),
      link(home!.id),
      web("https://example.com"),
      web("https://EXAMPLE.com/"),
    ]) {
      expect((await change(ana, workspaceId, id, input)).status).toBe(200);
    }
    await expect(
      outcome(change(sam, workspaceId, id, web("https://example.com", "Other"))),
    ).resolves.toEqual(refused);
    const { links } = await read(ana, workspaceId, id);
    expect(links.map(({ title }) => title)).toEqual(["Notes", "Plan"]);
    await expect(
      ana.ask(endpoints.page, { workspaceId, pageId: page.id }, null),
    ).resolves.toMatchObject({ projects: [{ id }] });

    for (const _ of ["once", "twice"]) {
      const gone = await change(ana, workspaceId, id, { property: "unlink", id: links[0]!.id });
      expect(gone.status).toBe(200);
    }
    await expect(read(ana, workspaceId, id)).resolves.toMatchObject({ home, links: [links[1]] });
    const pages = await listPages(sam, workspaceId);
    expect(pages.map(({ title }) => title).toSorted()).toEqual(["Home", "Mobile launch", "Notes"]);
  });

  it("goes with its page, and the project stays", async () => {
    const workspaceId = await team();
    const { id, home } = await add(ana, workspaceId);
    await ana.ask(endpoints.trashPage, { workspaceId, pageId: home!.id }, null);
    await trashedDaysAgo(home!.id, 31);
    await unrestricted((tx) => tx.$queryRaw`SELECT purge_expired_pages()::text`);
    await expect(read(ana, workspaceId, id)).resolves.toMatchObject({ home: null, links: [] });
  });
});

const target = (to: string): ChangeProjectInput => ({ property: "target", from: null, to });

describe("a property", () => {
  it("keeps the first of two changes, says so once and lets another one through", async () => {
    const workspaceId = await team();
    const { id } = await add(ana, workspaceId);
    expect((await change(ana, workspaceId, id, target("2027-03-01"))).status).toBe(200);
    await expect(outcome(change(sam, workspaceId, id, target("2027-04-01")))).resolves.toEqual(
      refused,
    );
    expect((await change(ana, workspaceId, id, target("2027-03-01"))).status).toBe(200);
    for (const input of [
      { property: "start", from: null, to: "2027-01-05" },
      { property: "lead", from: null, to: sam.id },
      { property: "summary", from: null, to: "The first app" },
      status("backlog", "in_progress"),
    ] satisfies Array<ChangeProjectInput>) {
      expect((await change(sam, workspaceId, id, input)).status).toBe(200);
    }
    const project = await read(ana, workspaceId, id);
    const lead = { userId: sam.id, name: "Sam" };
    expect(project).toMatchObject({
      targetOn: "2027-03-01",
      startOn: "2027-01-05",
      lead,
      summary: "The first app",
      status: "in_progress",
    });
    expect(said(project.activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "target", from: null, to: "2027-03-01", by: "Ana" },
      { kind: "start", from: null, to: "2027-01-05", by: "Sam" },
      { kind: "lead", from: null, to: lead, by: "Sam" },
      { kind: "summary", from: null, to: "The first app", by: "Sam" },
      { kind: "status", from: "backlog", to: "in_progress", by: "Sam" },
    ]);
  });
});

const named = async (workspaceId: string, id: string) =>
  (await read(ana, workspaceId, id)).milestoneDetails.map(({ name }) => name);

describe("a milestone", () => {
  const beta = { name: "Beta", dueOn: "2027-02-01" };
  const alpha = { name: "Alpha", dueOn: "2027-02-01" };
  const launch = { name: "Launch", dueOn: "2027-01-05" };

  it("stands in the order of its day, also when two are added at once", async () => {
    const workspaceId = await team();
    const { id } = await add(ana, workspaceId);
    const first = milestone(null, beta);
    const responses = await Promise.all([
      change(ana, workspaceId, id, first),
      change(sam, workspaceId, id, milestone(null, alpha)),
      change(ana, workspaceId, id, first),
      change(sam, workspaceId, id, milestone(null, launch)),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200]);
    await expect(named(workspaceId, id)).resolves.toEqual(["Launch", "Alpha", "Beta"]);
    await expect(
      outcome(change(sam, workspaceId, id, milestone(null, launch, first.id))),
    ).resolves.toEqual(refused);
    expect(said((await read(ana, workspaceId, id)).activity)).toHaveLength(1);
  });

  it("takes a new name and a new day from two people, but not two new days", async () => {
    const workspaceId = await team();
    const { id } = await add(ana, workspaceId);
    const added = milestone(null, beta);
    await change(ana, workspaceId, id, added);
    const renamed = milestone(beta, { ...beta, name: "Public beta" }, added.id);
    const moved = milestone(beta, { ...beta, dueOn: "2027-02-08" }, added.id);
    expect((await change(ana, workspaceId, id, renamed)).status).toBe(200);
    expect((await change(sam, workspaceId, id, moved)).status).toBe(200);
    await expect(
      outcome(
        change(
          ana,
          workspaceId,
          id,
          milestone(beta, { name: "Third", dueOn: "2027-02-09" }, added.id),
        ),
      ),
    ).resolves.toEqual(refused);
    const { milestoneDetails } = await read(ana, workspaceId, id);
    expect(milestoneDetails).toMatchObject([{ name: "Public beta", dueOn: "2027-02-08" }]);

    await expect(
      outcome(change(ana, workspaceId, id, milestone(beta, null, added.id))),
    ).resolves.toEqual(refused);
    const now = { name: "Public beta", dueOn: "2027-02-08" };
    for (const _ of ["once", "twice"]) {
      const gone = await change(ana, workspaceId, id, milestone(now, null, added.id));
      expect(gone.status).toBe(200);
    }
    await expect(named(workspaceId, id)).resolves.toEqual([]);
    await expect(
      outcome(change(sam, workspaceId, id, milestone(now, beta, added.id))),
    ).resolves.toEqual(refused);
  });
});

describe("Trash", () => {
  it("takes a project and gives it back, each once", async () => {
    const workspaceId = await team();
    const [{ id }, other] = [await add(ana, workspaceId), await add(ana, workspaceId)];
    for (const _ of ["once", "twice"]) {
      await trash(sam, workspaceId, id);
    }
    await expect(
      outcome(change(ana, workspaceId, id, status("backlog", "planned"))),
    ).resolves.toEqual(missing);
    expect((await list(ana, workspaceId)).map((project) => project.id)).toEqual([other.id]);
    await expect(ana.ask(endpoints.trashedProjects, { workspaceId }, null)).resolves.toEqual([
      { id, name: "Mobile launch", kind: "project", daysLeft: 30 },
    ]);
    await restore(ana, workspaceId, id);
    const { activity } = await restore(ana, workspaceId, id);
    expect(said(activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "trashed", by: "Sam" },
      { kind: "restored", by: "Ana" },
    ]);
  });

  it("does not find a project of another workspace", async () => {
    const [forma, juniper] = [await team(), await found(ana, "Juniper")];
    const { id: projectId } = await add(ana, forma);
    const there = { workspaceId: juniper, projectId };
    for (const answer of [
      ana.call(endpoints.project, there, null),
      ana.call(endpoints.changeProject, there, status("backlog", "planned")),
      ana.call(endpoints.trashProject, there, null),
      ana.call(endpoints.restoreProject, there, null),
    ]) {
      await expect(outcome(answer)).resolves.toEqual(missing);
    }
    await expect(list(ana, juniper)).resolves.toEqual([]);
  });
});

const lead = (workspaceId: string, id: string) =>
  change(ana, workspaceId, id, { property: "lead", from: null, to: sam.id });

const removal = (workspaceId: string) =>
  ana.call(endpoints.removeMember, { workspaceId, userId: sam.id }, null);

const addIssue = (author: Person, workspaceId: string, input: Partial<CreateIssueInput> = {}) =>
  author.ask(endpoints.createIssue, { workspaceId }, issueDraft(input));
const issueDraft = (input: Partial<CreateIssueInput>): CreateIssueInput => ({
  id: randomUUID(),
  title: "Invoice",
  body: "",
  status: "todo",
  priority: "none",
  assigneeId: null,
  dueOn: null,
  parent: null,
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
  ...input,
});
const readIssue = (reader: Person, workspaceId: string, number: number) =>
  reader.ask(endpoints.issue, { workspaceId, number: String(number) }, null);
const changeIssue = (
  editor: Person,
  workspaceId: string,
  number: number,
  input: ChangeIssueInput,
) => editor.call(endpoints.changeIssue, { workspaceId, number: String(number) }, input);
const move = (
  from: Assignment,
  to: Assignment,
): Extract<ChangeIssueInput, { property: "project" }> => ({ property: "project", from, to });
const within = (projectId: string, milestoneId: string | null = null) => ({
  projectId,
  milestoneId,
});
const listIssues = (reader: Person, workspaceId: string, since: string | null = null) =>
  reader.ask(endpoints.issues, { workspaceId }, { since });
/** A project with one milestone for each name, a week apart. */
async function planned(workspaceId: string, name: string, ...names: Array<string>) {
  const { id } = await add(ana, workspaceId, { name });
  const milestones: Array<{ id: string; name: string }> = [];
  for (const [index, each] of names.entries()) {
    const input = milestone(null, { name: each, dueOn: `2027-01-0${index + 1}` });
    await change(ana, workspaceId, id, input);
    milestones.push({ id: input.id, name: each });
  }
  return { project: { id, name }, milestones };
}

describe("an issue in a project", () => {
  it("counts for the project and its milestone, and closes neither", async () => {
    const workspaceId = await team();
    const { project, milestones } = await planned(workspaceId, "Mobile", "Beta", "Launch", "Later");
    const [beta, launch] = milestones.map(({ id }) => within(project.id, id));
    await change(ana, workspaceId, project.id, status("backlog", "in_progress"));
    const first = await addIssue(ana, workspaceId, { assignment: beta! });
    for (const input of [
      { assignment: beta!, status: "canceled" },
      { assignment: launch!, status: "in_review" },
      { assignment: launch!, status: "duplicate" },
    ] as const) {
      await addIssue(ana, workspaceId, input);
    }
    await addIssue(ana, workspaceId);
    const counted = { issueCount: 4, progress: { done: 0, of: 2 }, milestones: { done: 0, of: 3 } };
    await expect(read(sam, workspaceId, project.id)).resolves.toMatchObject(counted);

    const close = { property: "status", from: "todo", to: "done" } as const;
    await changeIssue(ana, workspaceId, first.number, close);
    const after = { ...counted, progress: { done: 1, of: 2 }, milestones: { done: 1, of: 3 } };
    const now = await read(sam, workspaceId, project.id);
    expect(now).toMatchObject({ ...after, status: "in_progress" });
    expect(now.milestoneDetails).toMatchObject([
      { name: "Beta", progress: { done: 1, of: 1 }, isDone: true },
      { name: "Launch", progress: { done: 0, of: 1 }, isDone: false },
      { name: "Later", progress: { done: 0, of: 0 }, isDone: false },
    ]);
    await expect(list(sam, workspaceId)).resolves.toMatchObject([after]);

    await ana.ask(endpoints.trashIssue, { workspaceId, number: String(first.number) }, null);
    await expect(read(ana, workspaceId, project.id)).resolves.toMatchObject({
      issueCount: 3,
      progress: { done: 0, of: 1 },
      milestones: { done: 1, of: 3 },
    });
  });

  it("says where it went, and loses its milestone in another project", async () => {
    const workspaceId = await team();
    const mobile = await planned(workspaceId, "Mobile", "Beta");
    const web = await planned(workspaceId, "Web", "Relaunch");
    const [beta] = mobile.milestones;
    const [relaunch] = web.milestones;
    const { number } = await addIssue(ana, workspaceId);
    const steps = [null, within(mobile.project.id, beta!.id), within(web.project.id), null];
    for (const [index, to] of steps.slice(1).entries()) {
      const input = move(steps[index]!, to);
      expect((await changeIssue(ana, workspaceId, number, input)).status).toBe(200);
      expect((await changeIssue(ana, workspaceId, number, input)).status).toBe(200);
    }
    const { activity, assignment } = await readIssue(sam, workspaceId, number);
    expect(assignment).toBeNull();
    const inMobile = { project: mobile.project, milestone: beta };
    const inWeb = { project: web.project, milestone: null };
    expect(activity.slice(1)).toMatchObject([
      { kind: "project", from: null, to: inMobile },
      { kind: "project", from: inMobile, to: inWeb },
      { kind: "project", from: inWeb, to: null },
    ]);

    const invalid = problem(400, "invalid");
    for (const to of [
      within(randomUUID()),
      within(mobile.project.id, relaunch!.id),
      within(mobile.project.id, randomUUID()),
    ]) {
      await expect(outcome(changeIssue(ana, workspaceId, number, move(null, to)))).resolves.toEqual(
        invalid,
      );
      await expect(
        outcome(ana.call(endpoints.createIssue, { workspaceId }, issueDraft({ assignment: to }))),
      ).resolves.toEqual(invalid);
    }
  });

  it("refuses a move of someone who saw another milestone, and keeps its place", async () => {
    const workspaceId = await team();
    const { project, milestones } = await planned(workspaceId, "Mobile", "Beta");
    const { project: web } = await planned(workspaceId, "Web");
    const { number } = await addIssue(ana, workspaceId, { assignment: within(project.id) });
    const seen = within(project.id);
    const beta = within(project.id, milestones[0]!.id);
    await changeIssue(sam, workspaceId, number, move(seen, beta));
    const drop = {
      property: "position",
      to: "5",
      change: move(seen, within(web.id)),
    } as const;
    await expect(outcome(changeIssue(ana, workspaceId, number, drop))).resolves.toEqual(refused);
    await expect(readIssue(ana, workspaceId, number)).resolves.toMatchObject({
      assignment: beta,
      position: null,
    });
    await changeIssue(ana, workspaceId, number, { ...drop, change: move(beta, within(web.id)) });
    await expect(readIssue(ana, workspaceId, number)).resolves.toMatchObject({
      assignment: within(web.id),
      position: "5",
    });
    await expect(outcome(changeIssue(sam, workspaceId, number, move(seen, beta)))).resolves.toEqual(
      refused,
    );
  });

  it.each([
    ["the issue", [200, 200]],
    ["the deletion", [400, 200]],
  ])("loses a milestone that someone deletes, by who came first: %s", async (first, statuses) => {
    const workspaceId = await team();
    const { project, milestones } = await planned(workspaceId, "Mobile", "Beta");
    const beta = milestones[0]!;
    const { number } = await addIssue(ana, workspaceId);
    const assigning = () =>
      changeIssue(ana, workspaceId, number, move(null, within(project.id, beta.id)));
    const seen = { name: "Beta", dueOn: "2027-01-01" };
    const deleting = () => change(sam, workspaceId, project.id, milestone(seen, null, beta.id));
    const isIn = first === "the issue";
    const { waiting } = await holdWorkspace(workspaceId, async (tx) => {
      const one = isIn ? assigning() : deleting();
      await untilBlocked(tx, 1);
      const other = isIn ? deleting() : assigning();
      await untilBlocked(tx, 2);
      return { waiting: Promise.all(isIn ? [one, other] : [other, one]) };
    });
    expect((await waiting).map((response) => response.status)).toEqual(statuses);
    const { assignment, activity } = await readIssue(ana, workspaceId, number);
    expect(assignment).toEqual(isIn ? within(project.id) : null);
    expect(activity.slice(2)).toMatchObject(
      isIn
        ? [
            {
              by: { name: "Sam" },
              kind: "project",
              from: { project, milestone: beta },
              to: { project, milestone: null },
            },
          ]
        : [],
    );
  });

  it("comes back as it was with its project, whatever else changed meanwhile", async () => {
    const workspaceId = await team();
    const { project, milestones } = await planned(workspaceId, "Mobile", "Beta");
    const { project: web } = await planned(workspaceId, "Web");
    const beta = within(project.id, milestones[0]!.id);
    const [kept, moved] = [
      await addIssue(ana, workspaceId, { assignment: beta }),
      await addIssue(ana, workspaceId, { assignment: beta }),
    ];
    // Other tests hold the cursor back, so that a new issue comes more than once.
    const cursor = await vi.waitFor(async () => {
      const all = await listIssues(sam, workspaceId);
      expect((await listIssues(sam, workspaceId, all.cursor)).issues).toEqual([]);
      return all.cursor;
    }, 20_000);
    await trash(ana, workspaceId, project.id);
    const gone = await listIssues(sam, workspaceId, cursor);
    expect(gone.projects.map(({ id }) => id)).toEqual([web.id]);
    expect(gone.issues.map(({ assignment }) => assignment)).toEqual([null, null]);

    const urgent = { property: "priority", from: "none", to: "urgent" } as const;
    await changeIssue(ana, workspaceId, kept.number, urgent);
    await changeIssue(ana, workspaceId, moved.number, move(null, within(web.id)));
    await expect(
      outcome(changeIssue(ana, workspaceId, kept.number, move(null, within(project.id)))),
    ).resolves.toEqual(problem(400, "invalid"));
    await restore(ana, workspaceId, project.id);
    const back = await listIssues(sam, workspaceId, gone.cursor);
    expect(back.projects.map(({ name }) => name)).toEqual(["Mobile", "Web"]);
    expect(back.issues).toMatchObject([
      { id: moved.id, assignment: within(web.id) },
      { id: kept.id, assignment: beta, priority: "urgent" },
    ]);
  });

  it("tells every list of a new name, although no issue changed", async () => {
    const workspaceId = await team();
    const { project } = await planned(workspaceId, "Mobile");
    const { cursor } = await listIssues(sam, workspaceId);
    await change(ana, workspaceId, project.id, { property: "name", from: "Mobile", to: "App" });
    await expect(listIssues(sam, workspaceId, cursor)).resolves.toMatchObject({
      issues: [],
      projects: [{ id: project.id, name: "App", status: "backlog", leadId: null, milestones: [] }],
    });
  });
});

describe("leaving", () => {
  it.each(["is removed", "leaves"])("clears the open projects of someone who %s", async (how) => {
    const workspaceId = await team();
    const mine = { leadId: sam.id };
    const { id: open } = await add(ana, workspaceId, { ...mine, status: "planned" });
    const { id: trashed } = await add(ana, workspaceId, mine);
    const { id: closed } = await add(ana, workspaceId, { ...mine, status: "completed" });
    await trash(ana, workspaceId, trashed);
    const remover = how === "leaves" ? sam : ana;
    await remover.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
    await restore(ana, workspaceId, trashed);

    const who = { userId: sam.id, name: "Sam" };
    const left = { kind: "lead_left", who, by: remover.name };
    for (const id of [open, trashed]) {
      const { lead, activity } = await read(ana, workspaceId, id);
      expect(lead).toBeNull();
      expect(said(activity).filter(({ kind }) => kind === "lead_left")).toEqual([left]);
    }
    expect((await read(ana, workspaceId, closed)).lead).toEqual(who);
    await change(ana, workspaceId, closed, status("completed", "in_progress"));
    const again = await read(ana, workspaceId, closed);
    expect(again.lead).toBeNull();
    expect(said(again.activity).slice(1)).toEqual([
      { kind: "status", from: "completed", to: "in_progress", by: "Ana" },
      { ...left, by: "Ana" },
    ]);
  });

  it.each([
    ["the lead", [200, 200]],
    ["the removal", [400, 200]],
  ])("answers a new lead by who came first: %s", async (first, statuses) => {
    const workspaceId = await team();
    const { id } = await add(ana, workspaceId);
    const { waiting } = await holdWorkspace(workspaceId, async (tx) => {
      const one = first === "the lead" ? lead(workspaceId, id) : removal(workspaceId);
      await untilBlocked(tx, 1);
      const other = first === "the lead" ? removal(workspaceId) : lead(workspaceId, id);
      await untilBlocked(tx, 2);
      return { waiting: Promise.all(first === "the lead" ? [one, other] : [other, one]) };
    });
    expect((await waiting).map((response) => response.status)).toEqual(statuses);
    expect((await read(ana, workspaceId, id)).lead).toBeNull();
  });
});

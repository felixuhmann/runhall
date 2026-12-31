import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { api, endpoints } from "@company/shared";
import type {
  ChangeObjectiveInput,
  CreateProjectInput,
  PostUpdateInput,
  ProjectStatus,
  WorkHealth,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  DAY,
  addIssue,
  db,
  found,
  join,
  outcome,
  person,
  problem,
  stored,
  unrestricted,
  untilBlocked,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

const missing = problem(404, "not_found");
const invalid = problem(400, "invalid");

const draft = (input: Partial<CreateProjectInput>): CreateProjectInput => ({
  id: randomUUID(),
  name: "Mobile launch",
  summary: null,
  leadId: null,
  status: "in_progress",
  startOn: null,
  targetOn: null,
  companyId: null,
  ...input,
});
const update = (health: WorkHealth = "at_risk", body = "We wait."): PostUpdateInput => ({
  id: randomUUID(),
  health,
  body,
});

/** A team of two, and what one can do with its projects and objectives. */
async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  const inProject = (projectId: string) => ({ workspaceId, projectId });
  const inObjective = (objectiveId: string) => ({ workspaceId, objectiveId });
  return {
    workspaceId,
    inProject,
    inObjective,
    addProject: (input: Partial<CreateProjectInput> = {}) =>
      ana.ask(endpoints.createProject, { workspaceId }, draft(input)),
    addObjective: (input: Partial<CreateProjectInput> = {}) =>
      ana.ask(endpoints.createObjective, { workspaceId }, draft({ name: "Ten teams", ...input })),
    project: (id: string, reader = ana) => reader.ask(endpoints.project, inProject(id), null),
    objective: (id: string, reader = ana) => reader.ask(endpoints.objective, inObjective(id), null),
    projects: () => ana.ask(endpoints.projects, { workspaceId }, null),
    objectives: () => ana.ask(endpoints.objectives, { workspaceId }, null),
    move: (id: string, from: ProjectStatus, to: ProjectStatus) =>
      ana.ask(endpoints.changeProject, inProject(id), { property: "status", from, to }),
    change: (id: string, input: ChangeObjectiveInput, editor = ana) =>
      editor.call(endpoints.changeObjective, inObjective(id), input),
    serve: (id: string, projectId: string, isServed = true) =>
      ana.ask(endpoints.changeObjective, inObjective(id), {
        property: "project",
        projectId,
        isServed,
      }),
    post: (projectId: string, input: PostUpdateInput, author = ana) =>
      author.ask(endpoints.postProjectUpdate, inProject(projectId), input),
    updates: (projectId: string) => ana.ask(endpoints.projectUpdates, inProject(projectId), null),
  };
}

describe("an objective", () => {
  it("has a home, an owner and what happened to it, and is in no list of projects", async () => {
    const { workspaceId, addObjective, addProject, objective, objectives, projects, change } =
      await team();
    const app = await addProject();
    const input = { name: "Ten teams", summary: "They pay", leadId: sam.id };
    const { id, home } = await addObjective({ ...input, targetOn: "2027-03-31" });
    await expect(
      change(id, { property: "status", from: "in_progress", to: "planned" }, sam),
    ).resolves.toMatchObject({ status: 200 });
    const shown = await objective(id, sam);
    expect(shown).toMatchObject({
      kind: "objective",
      name: input.name,
      summary: input.summary,
      lead: { userId: sam.id, name: "Sam" },
      status: "planned",
      targetOn: "2027-03-31",
      latest: null,
      projects: [],
      progress: { done: 0, of: 0 },
      home: { title: "Ten teams" },
    });
    expect(shown.activity.map(({ kind, by }) => [kind, by.name])).toEqual([
      ["created", "Ana"],
      ["status", "Sam"],
    ]);
    expect((await objectives()).map((each) => each.id)).toEqual([id]);
    expect((await projects()).map((each) => each.id)).toEqual([app.id]);
    const page = await sam.ask(endpoints.page, { workspaceId, pageId: home!.id }, null);
    expect(page.projects).toEqual([{ id, name: "Ten teams", kind: "objective" }]);
    const { projects: choices } = await ana.ask(api.issues.list, { workspaceId }, { since: null });
    expect(choices.map((each) => each.id)).toEqual([app.id]);
  });

  it("stays active when all its projects are completed", async () => {
    const { addObjective, addProject, serve, move, objective, objectives } = await team();
    const { id } = await addObjective();
    const [app, web] = [await addProject(), await addProject({ name: "Web" })];
    await serve(id, app.id);
    await serve(id, web.id);
    expect((await objective(id)).progress).toEqual({ done: 0, of: 2 });
    await move(app.id, "in_progress", "completed");
    await move(web.id, "in_progress", "completed");
    const { status, progress, activity } = await objective(id);
    expect({ status, progress }).toEqual({ status: "in_progress", progress: { done: 2, of: 2 } });
    expect(activity.map(({ kind }) => kind)).toEqual(["created"]);
    expect(await objectives()).toMatchObject([{ id, status, progress }]);
  });

  it("lists a canceled project and does not count it", async () => {
    const { addObjective, addProject, serve, objective } = await team();
    const { id } = await addObjective();
    const { id: canceled } = await addProject({ status: "canceled" });
    await serve(id, canceled);
    await expect(objective(id)).resolves.toMatchObject({
      progress: { done: 0, of: 0 },
      projects: [{ id: canceled, status: "canceled" }],
    });
  });

  it("gets and loses a project, which can serve several, and each once", async () => {
    const { addObjective, addProject, serve, objective, project } = await team();
    const [teams, trust] = [await addObjective(), await addObjective({ name: "Trust" })];
    const { id } = await addProject();
    for (const _ of ["once", "twice"]) {
      await serve(teams.id, id);
    }
    await serve(trust.id, id);
    expect((await objective(teams.id)).projects).toHaveLength(1);
    expect((await project(id)).objectives).toEqual([
      { id: teams.id, name: "Ten teams" },
      { id: trust.id, name: "Trust" },
    ]);
    for (const _ of ["once", "twice"]) {
      await serve(teams.id, id, false);
    }
    expect((await objective(teams.id)).projects).toEqual([]);
    expect((await project(id)).objectives).toEqual([{ id: trust.id, name: "Trust" }]);
  });

  it("keeps its projects through Trash, on both sides", async () => {
    const { workspaceId, inObjective, inProject, ...on } = await team();
    const [{ id }, app] = [await on.addObjective(), await on.addProject()];
    await on.serve(id, app.id);
    await on.post(app.id, update());
    await ana.ask(endpoints.trashProject, inProject(app.id), null);
    await expect(on.objective(id)).resolves.toMatchObject({
      projects: [],
      progress: { done: 0, of: 0 },
    });
    await expect(
      outcome(on.change(id, { property: "project", projectId: app.id, isServed: false })),
    ).resolves.toEqual(invalid);
    await ana.ask(endpoints.restoreProject, inProject(app.id), null);
    await expect(on.objective(id)).resolves.toMatchObject({
      projects: [{ id: app.id, latest: { health: "at_risk", by: { name: "Ana" } } }],
    });

    await ana.ask(endpoints.trashObjective, inObjective(id), null);
    expect((await on.project(app.id)).objectives).toEqual([]);
    await expect(ana.ask(endpoints.trashedProjects, { workspaceId }, null)).resolves.toEqual([
      { id, name: "Ten teams", kind: "objective", daysLeft: 30 },
    ]);
    await expect(outcome(ana.call(endpoints.objective, inObjective(id), null))).resolves.toEqual(
      missing,
    );
    const back = await ana.ask(endpoints.restoreObjective, inObjective(id), null);
    expect(back.projects.map((each) => each.id)).toEqual([app.id]);
    expect((await on.project(app.id)).objectives).toEqual([{ id, name: "Ten teams" }]);
  });

  it("takes no milestone, no link and no other objective, and no issue goes into it", async () => {
    const { workspaceId, inProject, inObjective, ...on } = await team();
    const [{ id }, other, app] = [
      await on.addObjective(),
      await on.addObjective(),
      await on.addProject(),
    ];
    const milestone = {
      property: "milestone",
      id: randomUUID(),
      from: null,
      to: { name: "Beta", dueOn: "2027-01-08" },
    } as const;
    const link = {
      property: "link",
      to: { kind: "web", url: "https://example.com", title: "Plan" },
    } as const;
    const before = await stored(workspaceId);
    // The path for projects does not find an objective, and the other way round.
    for (const answer of [
      ana.call(endpoints.project, inProject(id), null),
      ana.call(endpoints.changeProject, inProject(id), milestone),
      ana.call(endpoints.changeProject, inProject(id), link),
      ana.call(endpoints.trashProject, inProject(id), null),
      ana.call(endpoints.postProjectUpdate, inProject(id), update()),
      ana.call(endpoints.projectUpdates, inProject(id), null),
      ana.call(endpoints.objective, inObjective(app.id), null),
      ana.call(endpoints.trashObjective, inObjective(app.id), null),
      ana.call(endpoints.postObjectiveUpdate, inObjective(app.id), update()),
    ]) {
      await expect(outcome(answer)).resolves.toEqual(missing);
    }
    const path = `/api/workspaces/${workspaceId}/objectives/${id}`;
    for (const input of [milestone, link]) {
      const response = await ana.send("PATCH", path, input);
      expect(response.status).toBe(400);
    }
    await expect(
      outcome(on.change(id, { property: "project", projectId: other.id, isServed: true })),
    ).resolves.toEqual(invalid);
    const { number } = await addIssue(ana, workspaceId, {});
    const into = { projectId: id, milestoneId: null };
    await expect(
      outcome(
        ana.call(
          api.issues.change,
          { workspaceId, number: String(number) },
          { property: "project", from: null, to: into },
        ),
      ),
    ).resolves.toEqual(invalid);
    const after = await stored(workspaceId);
    expect(after.projects).toEqual(before.projects);
    expect(after.updates).toEqual([]);
    expect(after.issues).toMatchObject([{ projectId: null }]);
  });

  it("keeps its home from whoever cannot open that page", async () => {
    const { workspaceId, addObjective, objective } = await team();
    const { id, home } = await addObjective();
    await ana.ask(
      endpoints.setPageAccess,
      { workspaceId, pageId: home!.id },
      {
        access: { kind: "selected", readerIds: [], roleIds: [] },
        base: { kind: "everyone" },
      },
    );
    await expect(objective(id, sam)).resolves.toMatchObject({ name: "Ten teams", home: null });
    await expect(objective(id)).resolves.toMatchObject({ home: { id: home!.id } });
  });

  it("loses an owner who leaves while it is open, also in Trash", async () => {
    const { workspaceId, inObjective, addObjective, objective } = await team();
    const mine = { leadId: sam.id };
    const [open, trashed, closed] = [
      await addObjective(mine),
      await addObjective(mine),
      await addObjective({ ...mine, status: "completed" }),
    ];
    await ana.ask(endpoints.trashObjective, inObjective(trashed.id), null);
    await ana.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
    await ana.ask(endpoints.restoreObjective, inObjective(trashed.id), null);
    for (const { id } of [open, trashed]) {
      const { lead, activity } = await objective(id);
      expect(lead).toBeNull();
      expect(activity).toContainEqual(
        expect.objectContaining({ kind: "lead_left", who: { userId: sam.id, name: "Sam" } }),
      );
    }
    expect((await objective(closed.id)).lead).toEqual({ userId: sam.id, name: "Sam" });
  });

  it("is found by its name and summary, and not by the words of an update", async () => {
    const { workspaceId, addObjective, addProject, inObjective } = await team();
    const { id } = await addObjective({ summary: "Customers who pay" });
    const app = await addProject({ summary: "Customers order here" });
    await ana.ask(endpoints.postObjectiveUpdate, inObjective(id), update("at_risk", "Zebra"));
    const search = async (query: string) => {
      const { projects, objectives } = await ana.ask(endpoints.search, { workspaceId }, { query });
      return { projects: projects.map((it) => it.id), objectives: objectives.map((it) => it.id) };
    };
    await expect(search('"customers"')).resolves.toEqual({ projects: [app.id], objectives: [id] });
    await expect(search('"teams"')).resolves.toEqual({ projects: [], objectives: [id] });
    await expect(search('"zebra"')).resolves.toEqual({ projects: [], objectives: [] });
  });
});

describe("an update", () => {
  it("says the health with who wrote it and when, wherever the project stands", async () => {
    const { inObjective, ...on } = await team();
    const [{ id }, app] = [await on.addObjective(), await on.addProject()];
    await on.serve(id, app.id);
    const first = update("on_track", "All is well.");
    await on.post(app.id, first);
    const newest = update("at_risk", "The store takes a week.\n\nWe may be late.");
    await on.post(app.id, newest, sam);
    const updates = await on.updates(app.id);
    expect(updates).toMatchObject([
      { ...newest, by: { name: "Sam", face: null }, thread: null },
      { ...first, by: { name: "Ana" } },
    ]);
    const { health, by, at } = updates[0]!;
    expect((await on.project(app.id)).latest).toEqual(updates[0]);
    expect((await on.projects())[0]!.latest).toEqual({ health, by, at });
    expect((await on.objective(id)).projects[0]!.latest).toEqual({ health, by, at });
    // It is about the project. The objective has none of its own.
    expect((await on.objective(id)).latest).toBeNull();
    const own = update("off_track", "Two teams left.");
    await ana.ask(endpoints.postObjectiveUpdate, inObjective(id), own);
    await expect(on.objective(id)).resolves.toMatchObject({ latest: own });
    await expect(on.objectives()).resolves.toMatchObject([{ latest: { health: "off_track" } }]);
    await expect(ana.ask(endpoints.objectiveUpdates, inObjective(id), null)).resolves.toMatchObject(
      [own],
    );
  });

  it("is posted once, also when an earlier one comes again after newer ones", async () => {
    const { workspaceId, inProject, addProject, post, updates, project } = await team();
    const { id } = await addProject();
    const [first, newer] = [update("on_track"), update("off_track")];
    const both = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
      const waiting = Promise.all([post(id, first), post(id, first)]);
      await untilBlocked(tx, 2);
      return { waiting };
    });
    await both.waiting;
    await post(id, newer);
    await post(id, first);
    // Other words under the same ID are the same update.
    await post(id, { ...first, body: "Changed" });
    expect((await updates(id)).map((it) => [it.id, it.body])).toEqual([
      [newer.id, newer.body],
      [first.id, first.body],
    ]);
    expect((await project(id)).latest?.id).toBe(newer.id);
    // Nobody can post under the ID of somebody else.
    await expect(
      outcome(sam.call(endpoints.postProjectUpdate, inProject(id), first)),
    ).resolves.toEqual(problem(409, "already_created"));
  });

  it("is the newest everywhere that was posted last, whoever asked at the same time", async () => {
    const { addProject, post, updates, project, projects } = await team();
    const { id } = await addProject();
    await Promise.all(
      [ana, sam, ana, sam].map((author, index) =>
        post(id, update(index % 2 ? "at_risk" : "off_track", `${index}`), author),
      ),
    );
    const all = await updates(id);
    expect(all.map(({ at }) => at)).toEqual(
      all
        .map(({ at }) => at)
        .toSorted()
        .toReversed(),
    );
    expect((await project(id)).latest).toEqual(all[0]);
    expect((await projects())[0]!.latest?.at).toBe(all[0]!.at);
  });

  it("needs words, and a project that is not in Trash", async () => {
    const { workspaceId, inProject, addProject } = await team();
    const { id } = await addProject();
    const path = `/api/workspaces/${workspaceId}/projects/${id}/updates`;
    expect((await ana.send("POST", path, { ...update(), body: "  " })).status).toBe(400);
    expect((await ana.send("POST", path, { ...update(), health: "fine" })).status).toBe(400);
    await ana.ask(endpoints.trashProject, inProject(id), null);
    for (const answer of [
      ana.call(endpoints.postProjectUpdate, inProject(id), update()),
      ana.call(endpoints.projectUpdates, inProject(id), null),
    ]) {
      await expect(outcome(answer)).resolves.toEqual(missing);
    }
    expect((await stored(workspaceId)).updates).toEqual([]);
  });

  it("gives nobody news", async () => {
    const { workspaceId, addProject, post } = await team();
    const { id } = await addProject({ leadId: sam.id });
    const before = (await stored(workspaceId)).log;
    const inbox = await sam.ask(endpoints.inbox, { workspaceId }, null);
    await post(id, update("off_track"));
    expect((await stored(workspaceId)).log).toEqual(before);
    await expect(sam.ask(endpoints.inbox, { workspaceId }, null)).resolves.toEqual(inbox);
  });

  it("goes with its project after 30 days, and with its workspace", async () => {
    const { workspaceId, inProject, inObjective, ...on } = await team();
    const [{ id }, app] = [await on.addObjective(), await on.addProject()];
    await on.serve(id, app.id);
    await on.post(app.id, update());
    await ana.ask(endpoints.postObjectiveUpdate, inObjective(id), update());
    await ana.ask(endpoints.trashProject, inProject(app.id), null);
    await unrestricted((tx) =>
      tx.project.updateMany({
        where: { id: app.id },
        data: { trashedAt: new Date(Date.now() - 30.01 * DAY) },
      }),
    );
    await db.$queryRaw`SELECT purge_expired_projects()::text`;
    const left = await stored(workspaceId);
    expect(left.updates).toMatchObject([{ projectId: id }]);
    expect(left.projects).toMatchObject([{ id, served: [] }]);
    await ana.ask(endpoints.deleteWorkspace, { workspaceId }, null);
    expect(await unrestricted((tx) => tx.workUpdate.count({ where: { workspaceId } }))).toBe(0);
  });
});

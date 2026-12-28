import { randomUUID } from "node:crypto";
import { customerOf, endpoints } from "@company/shared";
import type {
  Assignment,
  ChangeIssueInput,
  ChangeProjectInput,
  CreateIssueInput,
  CreateProjectInput,
  Issue,
  IssueList,
  Project,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addIssue, found, join, outcome, person, problem, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

/** Two companies, a project of the first one and one without a customer. */
async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  const company = async (name: string) => {
    const { id } = await ana.ask(
      endpoints.createCompany,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        website: null,
        about: null,
        relationship: "prospect",
        ownerId: null,
        labelIds: [],
      },
    );
    return { id, name };
  };
  const project = (name: string, input: Partial<CreateProjectInput> = {}) =>
    ana.ask(
      endpoints.createProject,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        summary: null,
        leadId: null,
        status: "backlog",
        startOn: null,
        targetOn: null,
        companyId: null,
        ...input,
      },
    );
  const [northstar, halden] = [await company("Northstar"), await company("Halden Studio")];
  const pilot = await project("Pilot", { companyId: northstar.id });
  const plain = await project("Plain");
  const add = (input: Partial<CreateIssueInput> = {}) => addIssue(ana, workspaceId, input);
  const read = ({ number }: Pick<Issue, "number">) =>
    ana.ask(endpoints.issue, { workspaceId, number: String(number) }, null);
  const change = ({ number }: Pick<Issue, "number">, input: ChangeIssueInput, who = sam) =>
    who.call(endpoints.changeIssue, { workspaceId, number: String(number) }, input);
  const move = (issue: Issue, from: Project | null, to: Project | null) =>
    change(issue, { property: "project", from: within(from), to: within(to) });
  const give = (issue: Issue, from: string | null, to: string | null) =>
    change(issue, { property: "customer", from, to });
  const changeProject = ({ id }: Project, input: ChangeProjectInput) =>
    sam.call(endpoints.changeProject, { workspaceId, projectId: id }, input);
  const list = (since: string | null = null) =>
    sam.ask(endpoints.issues, { workspaceId }, { since });
  const trash = (kind: "company" | "project", id: string) =>
    kind === "company"
      ? ana.ask(endpoints.trashCompany, { workspaceId, companyId: id }, null)
      : ana.ask(endpoints.trashProject, { workspaceId, projectId: id }, null);
  const restore = (kind: "company" | "project", id: string) =>
    kind === "company"
      ? ana.ask(endpoints.restoreCompany, { workspaceId, companyId: id }, null)
      : ana.ask(endpoints.restoreProject, { workspaceId, projectId: id }, null);
  return {
    workspaceId,
    northstar,
    halden,
    pilot,
    plain,
    add,
    read,
    move,
    give,
    changeProject,
    list,
    trash,
    restore,
  };
}

const within = (project: Pick<Project, "id"> | null): Assignment =>
  project && { projectId: project.id, milestoneId: null };
const saidOf = ({ activity }: Pick<Issue | Project, "activity">) =>
  activity.flatMap((line) =>
    line.kind === "customer" ? [[line.from?.name ?? null, line.to?.name ?? null]] : [],
  );
/** The transaction that wrote the issue last. */
const changeOf = ({ id }: Issue) =>
  unrestricted((tx) => tx.issue.findFirstOrThrow({ where: { id }, select: { changedXid: true } }));
const shown = ({ customer }: Issue) => customer?.name ?? null;

const invalid = problem(400, "invalid");
const elsewhere = problem(409, "changed_elsewhere");
const ofProject = problem(409, "customer_of_project");

describe("the customer of an issue", () => {
  it("follows its project at once, without a line in its activity", async () => {
    const { northstar, halden, pilot, add, read, changeProject, list } = await team();
    const issue = await add({ assignment: within(pilot) });
    const alone = await add({ companyId: northstar.id });
    const before = await list();
    const written = await changeOf(issue);
    expect(shown(issue)).toBe("Northstar");
    const to = { property: "customer", from: northstar.id, to: halden.id } as const;
    expect((await changeProject(pilot, to)).status).toBe(200);
    const after = await read(issue);
    expect(shown(after)).toBe("Halden Studio");
    expect(after.activity).toEqual(issue.activity);
    expect(shown(await read(alone))).toBe("Northstar");
    // An open list hears of it, and nothing was written on the issue.
    const answer = await list(before.cursor);
    await expect(changeOf(issue)).resolves.toEqual(written);
    const projects = new Map(answer.projects.map((project) => [project.id, project]));
    expect(before.issues.map((each) => customerOf(each, projects))).toEqual([
      northstar.id,
      halden.id,
    ]);
    expect(answer.companies).toEqual([halden, northstar]);
  });

  it("is that of the project it moves to, and the one it had says so", async () => {
    const { northstar, halden, pilot, plain, add, read, move } = await team();
    const issue = await add({ companyId: halden.id });
    expect((await move(issue, null, pilot)).status).toBe(200);
    const inside = await read(issue);
    expect(inside).toMatchObject({ companyId: null, customer: northstar });
    expect(saidOf(inside)).toEqual([["Halden Studio", "Northstar"]]);
    // From here on the project counts, so nothing more was chosen or lost.
    await move(issue, pilot, plain);
    const other = await read(issue);
    expect(shown(other)).toBeNull();
    expect(saidOf(other)).toHaveLength(1);

    const same = await add({ companyId: northstar.id });
    await move(same, null, pilot);
    expect(saidOf(await read(same))).toEqual([]);
    const none = await add({ companyId: halden.id });
    await move(none, null, plain);
    expect(saidOf(await read(none))).toEqual([["Halden Studio", null]]);
  });

  it("stays when it leaves its project", async () => {
    const { northstar, halden, pilot, add, read, move, give } = await team();
    const issue = await add({ assignment: within(pilot) });
    await move(issue, pilot, null);
    const alone = await read(issue);
    expect(alone).toMatchObject({ companyId: northstar.id, customer: northstar });
    expect(saidOf(alone)).toEqual([]);
    expect((await give(issue, northstar.id, halden.id)).status).toBe(200);
    expect(saidOf(await read(issue))).toEqual([["Northstar", "Halden Studio"]]);
    expect((await give(issue, halden.id, null)).status).toBe(200);
    expect(shown(await read(issue))).toBeNull();
  });

  it("cannot be another one than that of its project", async () => {
    const { workspaceId, northstar, halden, pilot, add, read, give } = await team();
    const issue = await add({ assignment: within(pilot) });
    await expect(outcome(give(issue, northstar.id, halden.id))).resolves.toEqual(ofProject);
    await expect(outcome(give(issue, northstar.id, null))).resolves.toEqual(ofProject);
    // What is so already counts as saved.
    expect((await give(issue, null, northstar.id)).status).toBe(200);
    expect(await read(issue)).toEqual(issue);
    const both = ana.call(
      endpoints.createIssue,
      { workspaceId },
      {
        id: randomUUID(),
        title: "Both",
        body: "",
        status: "todo",
        priority: "none",
        assigneeId: null,
        dueOn: null,
        parent: null,
        labelIds: [],
        assignment: within(pilot),
        companyId: halden.id,
      },
    );
    await expect(outcome(both)).resolves.toEqual(invalid);
  });

  it("is refused when somebody else was faster, or when there is no such company", async () => {
    const { northstar, halden, pilot, add, give, changeProject, trash } = await team();
    const issue = await add({ companyId: northstar.id });
    await expect(outcome(give(issue, null, halden.id))).resolves.toEqual(elsewhere);
    await expect(outcome(give(issue, northstar.id, randomUUID()))).resolves.toEqual(invalid);
    const set = (from: string | null, to: string | null) =>
      outcome(changeProject(pilot, { property: "customer", from, to }));
    await expect(set(null, halden.id)).resolves.toEqual(elsewhere);
    await expect(set(northstar.id, randomUUID())).resolves.toEqual(invalid);
    await trash("company", halden.id);
    await expect(outcome(give(issue, northstar.id, halden.id))).resolves.toEqual(invalid);
    await expect(set(northstar.id, halden.id)).resolves.toEqual(invalid);
  });

  it("stays one when two people choose at the same time", async () => {
    const { northstar, halden, add, read, give } = await team();
    const issue = await add();
    const answers = await Promise.all([
      give(issue, null, northstar.id),
      give(issue, null, halden.id),
    ]);
    expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([200, 409]));
    expect(saidOf(await read(issue))).toHaveLength(1);
  });

  it("is never kept in a project, also when both come at the same time", async () => {
    const { halden, pilot, add, read, move, give } = await team();
    const issues = await Promise.all(Array.from({ length: 6 }, () => add()));
    await Promise.all(
      issues.flatMap((issue) => [give(issue, null, halden.id), move(issue, null, pilot)]),
    );
    const after = await Promise.all(issues.map(read));
    expect(after.map(({ companyId }) => companyId)).toEqual(issues.map(() => null));
    expect(after.map(shown)).toEqual(issues.map(() => "Northstar"));
  });
});

describe("the customer of a project", () => {
  it("can be changed by everybody, with a line that names both", async () => {
    const { workspaceId, northstar, halden, pilot, changeProject } = await team();
    expect(pilot.company).toEqual(northstar);
    await changeProject(pilot, { property: "customer", from: northstar.id, to: halden.id });
    await changeProject(pilot, { property: "customer", from: halden.id, to: null });
    const after = await ana.ask(endpoints.project, { workspaceId, projectId: pilot.id }, null);
    expect(after.company).toBeNull();
    expect(saidOf(after)).toEqual([
      ["Northstar", "Halden Studio"],
      ["Halden Studio", null],
    ]);
  });

  it("is nowhere while the company is in Trash, and back once it is restored", async () => {
    const { workspaceId, northstar, pilot, add, read, list, trash, restore } = await team();
    const [inside, alone] = [
      await add({ assignment: within(pilot) }),
      await add({ companyId: northstar.id }),
    ];
    const projectNow = () => ana.ask(endpoints.project, { workspaceId, projectId: pilot.id }, null);
    const before = await list();
    await trash("company", northstar.id);
    expect((await projectNow()).company).toBeNull();
    expect((await read(inside)).customer).toBeNull();
    expect(await read(alone)).toMatchObject({ companyId: null, customer: null });
    const without = await list(before.cursor);
    expect(without.companies).toEqual([]);
    expect(without.projects.map(({ companyId }) => companyId)).toEqual([null, null]);
    const own = ({ issues }: IssueList) => issues.find(({ id }) => id === alone.id)?.companyId;
    expect(own(without)).toBeNull();
    await restore("company", northstar.id);
    expect((await projectNow()).company).toEqual(northstar);
    await expect(read(inside)).resolves.toEqual(inside);
    await expect(read(alone)).resolves.toEqual(alone);
    const back = await list(without.cursor);
    expect(back.companies).toEqual([northstar]);
    expect(own(back)).toBe(northstar.id);
  });

  it("goes along when an issue leaves the project while the company is in Trash", async () => {
    const { northstar, pilot, add, read, move, trash, restore } = await team();
    const issue = await add({ assignment: within(pilot) });
    await trash("company", northstar.id);
    await move(issue, pilot, null);
    expect(shown(await read(issue))).toBeNull();
    await restore("company", northstar.id);
    expect(shown(await read(issue))).toBe("Northstar");
  });

  it("counts again for its issues when the project comes back from Trash", async () => {
    const { northstar, halden, pilot, add, read, give, trash, restore } = await team();
    const [other, same, untouched] = [
      await add({ assignment: within(pilot) }),
      await add({ assignment: within(pilot) }),
      await add({ assignment: within(pilot) }),
    ];
    await trash("project", pilot.id);
    expect(shown(await read(other))).toBeNull();
    expect((await give(other, null, halden.id)).status).toBe(200);
    expect((await give(same, null, northstar.id)).status).toBe(200);
    await restore("project", pilot.id);
    const after = await read(other);
    expect(after).toMatchObject({ companyId: null, customer: northstar });
    expect(saidOf(after)).toEqual([
      [null, "Halden Studio"],
      ["Halden Studio", "Northstar"],
    ]);
    expect(saidOf(await read(same))).toEqual([[null, "Northstar"]]);
    expect(saidOf(await read(untouched))).toEqual([]);
  });
});

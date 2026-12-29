import { randomUUID } from "node:crypto";
import { byId, customerOf, endpoints } from "@company/shared";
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
const isGiven = problem(409, "customer_given");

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
    const places = { projects: byId(answer.projects), deals: byId(answer.deals) };
    expect(before.issues.map((each) => customerOf(each, places))).toEqual([
      northstar.id,
      halden.id,
    ]);
    expect(answer.companies).toEqual([halden, northstar]);
  });

  it("is covered by that of its project, and there again without it", async () => {
    const { northstar, halden, pilot, plain, add, read, move, changeProject } = await team();
    const issue = await add({ companyId: halden.id, assignment: within(plain) });
    expect(issue).toMatchObject({ companyId: halden.id, customer: halden });
    const set = async (from: string | null, to: string | null) => {
      expect((await changeProject(plain, { property: "customer", from, to })).status).toBe(200);
      return read(issue);
    };
    // What happens to the project writes nothing on the issue.
    const covered = await set(null, northstar.id);
    expect(covered).toMatchObject({ companyId: halden.id, customer: northstar });
    expect(covered.activity).toEqual(issue.activity);
    expect(shown(await set(northstar.id, null))).toBe("Halden Studio");

    // Whoever moves the issue reads which customer it has there.
    const seen = [];
    for (const [from, to] of [
      [plain, pilot],
      [pilot, plain],
      [plain, null],
      [null, pilot],
      [pilot, null],
    ] as const) {
      expect((await move(issue, from, to)).status).toBe(200);
      seen.push(shown(await read(issue)));
    }
    expect(seen).toEqual([
      "Northstar",
      "Halden Studio",
      "Halden Studio",
      "Northstar",
      "Halden Studio",
    ]);
    const after = await read(issue);
    expect(after.companyId).toBe(halden.id);
    expect(saidOf(after)).toEqual([
      ["Halden Studio", "Northstar"],
      ["Northstar", "Halden Studio"],
      ["Halden Studio", "Northstar"],
      ["Northstar", "Halden Studio"],
    ]);
  });

  it("is set on an issue in a project without one as on any other", async () => {
    const { northstar, halden, pilot, plain, add, read, move, give } = await team();
    const issue = await add({ assignment: within(plain) });
    expect((await give(issue, null, northstar.id)).status).toBe(200);
    expect((await give(issue, northstar.id, halden.id)).status).toBe(200);
    expect((await give(issue, halden.id, null)).status).toBe(200);
    expect(saidOf(await read(issue))).toEqual([
      [null, "Northstar"],
      ["Northstar", "Halden Studio"],
      ["Halden Studio", null],
    ]);
    // One that only had that of its project has none without it.
    const placed = await add({ assignment: within(pilot) });
    await move(placed, pilot, null);
    const alone = await read(placed);
    expect(alone).toMatchObject({ companyId: null, customer: null });
    expect(saidOf(alone)).toEqual([["Northstar", null]]);
  });

  it("cannot be another one than that of its project", async () => {
    const { workspaceId, northstar, halden, pilot, add, read, give } = await team();
    const issue = await add({ assignment: within(pilot) });
    await expect(outcome(give(issue, northstar.id, halden.id))).resolves.toEqual(isGiven);
    await expect(outcome(give(issue, northstar.id, null))).resolves.toEqual(isGiven);
    await expect(outcome(give(issue, null, halden.id))).resolves.toEqual(isGiven);
    // What is so already counts as saved, and nothing is stored.
    expect((await give(issue, null, northstar.id)).status).toBe(200);
    expect(await read(issue)).toEqual(issue);
    const both = (companyId: string) =>
      ana.call(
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
          dealId: null,
          companyId,
        },
      );
    await expect(outcome(both(halden.id))).resolves.toEqual(isGiven);
    const same = await both(northstar.id);
    expect(same.status).toBe(200);
    await expect(same.json()).resolves.toMatchObject({ companyId: null, customer: northstar });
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

  it("is that of the project whichever comes first, a move or another customer", async () => {
    const { halden, pilot, add, read, move, give } = await team();
    const issues = await Promise.all(Array.from({ length: 6 }, () => add()));
    const given = await Promise.all(
      issues.map(async (issue) => {
        const [answer] = await Promise.all([
          give(issue, null, halden.id),
          move(issue, null, pilot),
        ]);
        return answer.status === 200;
      }),
    );
    const after = await Promise.all(issues.map(read));
    expect(after.map(shown)).toEqual(issues.map(() => "Northstar"));
    // Only what was saved before the move stays set on the issue.
    expect(after.map(({ companyId }) => companyId === halden.id)).toEqual(given);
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

  it("covers that of an issue only while neither the project nor its company is in Trash", async () => {
    const { northstar, halden, pilot, add, read, give, trash, restore } = await team();
    const issue = await add({ assignment: within(pilot) });
    await trash("project", pilot.id);
    expect(shown(await read(issue))).toBeNull();
    expect((await give(issue, null, halden.id)).status).toBe(200);
    const own = await read(issue);
    expect(shown(own)).toBe("Halden Studio");
    await restore("project", pilot.id);
    expect(await read(issue)).toMatchObject({ companyId: halden.id, customer: northstar });
    await trash("company", northstar.id);
    expect(shown(await read(issue))).toBe("Halden Studio");
    await restore("company", northstar.id);
    const after = await read(issue);
    expect(after).toMatchObject({ companyId: halden.id, customer: northstar });
    expect(after.activity).toEqual(own.activity);
  });
});

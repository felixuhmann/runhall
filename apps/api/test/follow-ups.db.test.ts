import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type {
  Assignment,
  ChangeIssueInput,
  CreateIssueInput,
  Issue,
  IssueList,
} from "@company/shared";
import { beforeAll, expect, it } from "vite-plus/test";
import { addIssue, found, join, outcome, person, problem, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

/** Two companies with a deal each, a project of the first one and one without a customer. */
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
  const [northstar, halden] = [await company("Northstar"), await company("Halden Studio")];
  const { stages } = await ana.ask(endpoints.deals, { workspaceId }, null);
  const addDeal = async (name: string, companyId: string) => {
    const { id } = await ana.ask(
      endpoints.createDeal,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        description: "",
        companyId,
        stageId: stages[0]!.id,
        ownerId: null,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
      },
    );
    return { id, name, companyId, state: "open" as const };
  };
  const addProject = async (name: string, companyId: string | null) => {
    const { id } = await ana.ask(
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
        companyId,
      },
    );
    return id;
  };
  const read = ({ number }: Pick<Issue, "number">) =>
    ana.ask(endpoints.issue, { workspaceId, number: String(number) }, null);
  const change = ({ number }: Pick<Issue, "number">, input: ChangeIssueInput) =>
    sam.call(endpoints.changeIssue, { workspaceId, number: String(number) }, input);
  return {
    workspaceId,
    northstar,
    halden,
    portal: await addDeal("Portal", northstar.id),
    website: await addDeal("Website", halden.id),
    pilot: await addProject("Pilot", northstar.id),
    plain: await addProject("Plain", null),
    add: (input: Partial<CreateIssueInput> = {}) => addIssue(ana, workspaceId, input),
    read,
    change,
    give: (issue: Issue, from: string | null, to: string | null) =>
      change(issue, { property: "deal", from, to }),
    move: (issue: Issue, from: string | null, to: string | null) =>
      change(issue, { property: "project", from: within(from), to: within(to) }),
    changeDeal: (dealId: string, from: string, to: string) =>
      ana.ask(endpoints.changeDeal, { workspaceId, dealId }, { property: "company", from, to }),
    list: (since: string | null = null) => sam.ask(endpoints.issues, { workspaceId }, { since }),
  };
}

const within = (projectId: string | null): Assignment =>
  projectId === null ? null : { projectId, milestoneId: null };
const shown = ({ customer }: Issue) => customer?.name ?? null;
const placesIn = ({ activity }: Issue) =>
  activity.flatMap((line) =>
    line.kind === "deal" || line.kind === "customer"
      ? [[line.kind, line.from?.name ?? null, line.to?.name ?? null]]
      : [],
  );

const invalid = problem(400, "invalid");
const elsewhere = problem(409, "changed_elsewhere");
const isGiven = problem(409, "customer_given");
const clash = [
  409,
  JSON.stringify({
    error: "two_customers",
    clash: {
      project: { name: "Pilot", customer: "Northstar" },
      deal: { name: "Website", customer: "Halden Studio" },
    },
  }),
];

it("has the customer of its deal, which covers the own one and never writes it", async () => {
  const { northstar, halden, portal, website, pilot, plain, add, read, give, move } = await team();
  const issue = await add({ companyId: northstar.id, assignment: within(plain) });
  expect((await give(issue, null, website.id)).status).toBe(200);
  const given = await read(issue);
  expect(given).toMatchObject({ deal: website, companyId: northstar.id, customer: halden });
  expect((await give(issue, website.id, null)).status).toBe(200);
  expect(shown(await read(issue))).toBe("Northstar");
  // The project counts before the deal, and nobody reads of a customer that stays the same.
  expect((await give(issue, null, portal.id)).status).toBe(200);
  expect((await move(issue, plain, pilot)).status).toBe(200);
  const after = await read(issue);
  expect(after).toMatchObject({ companyId: northstar.id, customer: northstar });
  expect(placesIn(after)).toEqual([
    ["deal", null, "Website"],
    ["customer", "Northstar", "Halden Studio"],
    ["deal", "Website", null],
    ["customer", "Halden Studio", "Northstar"],
    ["deal", null, "Portal"],
  ]);
});

it("takes no other customer than that of its deal", async () => {
  const { workspaceId, northstar, halden, website, add, read, change } = await team();
  const issue = await add({ dealId: website.id });
  expect(issue).toMatchObject({ dealId: website.id, companyId: null, customer: halden });
  const customer = (from: string | null, to: string | null) =>
    outcome(change(issue, { property: "customer", from, to }));
  await expect(customer(halden.id, northstar.id)).resolves.toEqual(isGiven);
  await expect(customer(halden.id, null)).resolves.toEqual(isGiven);
  await expect(read(issue)).resolves.toEqual(issue);
  const input = { title: "Both", dealId: website.id, companyId: northstar.id };
  await expect(outcome(create(workspaceId, input))).resolves.toEqual(isGiven);
});

const create = (workspaceId: string, input: Partial<CreateIssueInput>) =>
  ana.call(
    endpoints.createIssue,
    { workspaceId },
    {
      id: randomUUID(),
      title: "Follow up",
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
    },
  );

it("is refused with both names when the project and the deal have two customers", async () => {
  const { workspaceId, website, pilot, add, read, give, move, list } = await team();
  const followUp = await add({ dealId: website.id });
  const placed = await add({ assignment: within(pilot) });
  await expect(outcome(move(followUp, null, pilot))).resolves.toEqual(clash);
  await expect(outcome(give(placed, null, website.id))).resolves.toEqual(clash);
  await expect(
    outcome(create(workspaceId, { dealId: website.id, assignment: within(pilot) })),
  ).resolves.toEqual(clash);
  await expect(read(followUp)).resolves.toEqual(followUp);
  await expect(read(placed)).resolves.toEqual(placed);
  expect((await list()).issues).toHaveLength(2);
});

it("keeps both when one of them gets another customer later, and the project decides", async () => {
  const {
    workspaceId,
    northstar,
    halden,
    portal,
    pilot,
    add,
    read,
    change,
    give,
    move,
    changeDeal,
  } = await team();
  const issue = await add({ dealId: portal.id, assignment: within(pilot) });
  const milestoneId = randomUUID();
  await ana.ask(
    endpoints.changeProject,
    { workspaceId, projectId: pilot },
    {
      property: "milestone",
      id: milestoneId,
      from: null,
      to: { name: "Beta", dueOn: "2027-01-08" },
    },
  );
  await changeDeal(portal.id, northstar.id, halden.id);
  const after = await read(issue);
  expect(after).toMatchObject({ dealId: portal.id, customer: northstar });
  expect(after.activity).toEqual(issue.activity);
  // It can still be worked on, and leave either of them.
  expect((await change(issue, { property: "status", from: "todo", to: "done" })).status).toBe(200);
  const atBeta = { projectId: pilot, milestoneId };
  for (const [from, to] of [
    [within(pilot), atBeta],
    [atBeta, within(pilot)],
  ] as const) {
    expect((await change(issue, { property: "project", from, to })).status).toBe(200);
  }
  expect((await move(issue, pilot, null)).status).toBe(200);
  expect(shown(await read(issue))).toBe("Halden Studio");
  expect((await move(issue, null, pilot)).status).toBe(409);
  expect((await give(issue, portal.id, null)).status).toBe(200);
  expect((await move(issue, null, pilot)).status).toBe(200);
});

it("stays with one customer when someone moves it while another one gives it a deal", async () => {
  const { website, pilot, add, read, give, move } = await team();
  const issues = await Promise.all(Array.from({ length: 6 }, () => add()));
  for (const issue of issues) {
    const answers = await Promise.all([
      outcome(give(issue, null, website.id)),
      outcome(move(issue, null, pilot)),
    ]);
    expect(answers.map(([status]) => status)).toEqual(expect.arrayContaining([200, 409]));
    expect(answers).toContainEqual(clash);
    const { dealId, assignment } = await read(issue);
    expect([dealId, assignment].filter((it) => it === null)).toHaveLength(1);
  }
});

it("is refused when somebody else was faster, or when there is no such deal", async () => {
  const { workspaceId, portal, website, add, give } = await team();
  const issue = await add({ dealId: portal.id });
  await expect(outcome(give(issue, null, website.id))).resolves.toEqual(elsewhere);
  await expect(outcome(give(issue, portal.id, randomUUID()))).resolves.toEqual(invalid);
  await ana.ask(endpoints.trashDeal, { workspaceId, dealId: website.id }, null);
  await expect(outcome(give(issue, portal.id, website.id))).resolves.toEqual(invalid);
  await expect(outcome(create(workspaceId, { dealId: website.id }))).resolves.toEqual(invalid);
});

it("stands without its deal while that is in Trash, and with it again once restored", async () => {
  const { workspaceId, northstar, halden, portal, website, add, read, list } = await team();
  const issue = await add({ dealId: website.id, companyId: null });
  await add({ dealId: portal.id });
  const before = await list();
  const dealOf = ({ issues }: IssueList) => issues.find(({ id }) => id === issue.id)?.dealId;
  expect(before.deals).toEqual([portal, website]);
  expect(before.companies).toEqual([halden, northstar]);

  await ana.ask(endpoints.trashDeal, { workspaceId, dealId: website.id }, null);
  expect(await read(issue)).toMatchObject({ dealId: null, deal: null, customer: null });
  // An open list hears of it.
  const without = await list(before.cursor);
  expect(dealOf(without)).toBeNull();
  expect(without.deals).toEqual([portal]);
  expect(without.companies).toEqual([northstar]);
  await ana.ask(endpoints.restoreDeal, { workspaceId, dealId: website.id }, null);
  await expect(read(issue)).resolves.toEqual(issue);
  expect(dealOf(await list(without.cursor))).toBe(website.id);

  // The company takes its deals along.
  await ana.ask(endpoints.trashCompany, { workspaceId, companyId: halden.id }, null);
  expect(await read(issue)).toMatchObject({ dealId: null, customer: null });
  await ana.ask(endpoints.restoreCompany, { workspaceId, companyId: halden.id }, null);
  await expect(read(issue)).resolves.toEqual(issue);
});

it("tells the lists of another customer of its deal without a word on the issue", async () => {
  const { northstar, halden, portal, add, changeDeal, list } = await team();
  const issue = await add({ dealId: portal.id });
  const row = () => unrestricted((tx) => tx.issue.findFirstOrThrow({ where: { id: issue.id } }));
  const before = await row();
  expect(before).toMatchObject({ companyId: null, dealId: portal.id });
  const { cursor } = await list();
  await changeDeal(portal.id, northstar.id, halden.id);
  const answer = await list(cursor);
  expect(answer.deals).toEqual([{ ...portal, companyId: halden.id }]);
  expect(answer.companies).toContainEqual(halden);
  await expect(row()).resolves.toEqual(before);
});

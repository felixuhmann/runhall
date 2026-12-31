import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { connect, inScope, Prisma } from "./index.ts";
import type { Transaction } from "./index.ts";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is required. Run pnpm run stack first.");
}
const db = connect(url);

async function person() {
  const id = randomUUID();
  await db.user.create({
    data: { id, name: "Person", email: id + "@example.test", emailVerified: true },
  });
  return id;
}

async function addMembers(
  tx: Transaction,
  workspaceId: string,
  members: Array<{ userId: string; role: "admin" | "member" }>,
) {
  await tx.actor.createMany({
    data: members.map(({ userId }) => ({ workspaceId, id: userId, kind: "person", userId })),
    skipDuplicates: true,
  });
  await tx.membership.createMany({ data: members.map((it) => ({ workspaceId, ...it })) });
}

async function workspace(ownerId: string) {
  const id = randomUUID();
  await inScope(db, { userId: ownerId, workspaceId: id }, async (tx) => {
    await tx.workspace.create({
      data: { id, name: "Same name", timeZone: "UTC", issuePrefix: "SAM", ownerId },
    });
    await addMembers(tx, id, [{ userId: ownerId, role: "admin" }]);
  });
  return id;
}

/** Adds a page the way the API does. Naming readers restricts it to them. */
async function page(
  scope: { userId: string; workspaceId: string },
  { readers, ...fields }: { id?: string; parentId?: string; readers?: Array<string> } = {},
) {
  const { workspaceId, userId } = scope;
  const id = fields.id ?? randomUUID();
  await inScope(db, scope, async (tx) => {
    await tx.page.create({
      data: { workspaceId, id, access: "everyone", revision: 1, createdBy: userId, ...fields },
    });
    await tx.pageRevision.create({ data: revision(scope, id, 1), select: { number: true } });
    if (readers) {
      await tx.pageReader.createMany({
        data: readers.map((reader) => ({ workspaceId, pageId: id, userId: reader })),
      });
      await tx.page.update({
        where: { workspaceId_id: { workspaceId, id } },
        data: { access: "selected" },
      });
    }
  });
  return id;
}

const revision = (
  { userId, workspaceId }: { userId: string; workspaceId: string },
  pageId: string,
  number: number,
) => ({ workspaceId, pageId, number, title: "Pay", body: "Salaries", authorId: userId });

/** Adds an issue the way the API does. */
async function issue(
  scope: { userId: string; workspaceId: string },
  { id = randomUUID(), assigneeId }: { id?: string; assigneeId?: string } = {},
) {
  const { workspaceId, userId } = scope;
  await inScope(db, scope, async (tx) => {
    const { last: number } = await tx.issueCounter.upsert({
      where: { workspaceId },
      create: { workspaceId, last: 1 },
      update: { last: { increment: 1 } },
    });
    await tx.issue.createMany({
      data: {
        workspaceId,
        id,
        number,
        revision: 1,
        status: "todo",
        priority: "none",
        ...(assigneeId && { assigneeId }),
      },
    });
    await tx.issueRevision.createMany({ data: issueText(scope, id, 1) });
    await tx.workEvent.createMany({ data: issueEvent(workspaceId, id, userId) });
    await tx.issueComment.createMany({ data: issueComment(workspaceId, id, userId) });
    await tx.issueFollower.createMany({ data: issueFollower(workspaceId, id, userId) });
  });
  return id;
}

const numberOf = (id: string) =>
  unrestricted(async (tx) => (await tx.issue.findFirstOrThrow({ where: { id } })).number);

/** Adds a second issue that is related to the first one. */
async function relation(scope: { userId: string; workspaceId: string }, id: string) {
  const other = await issue(scope);
  const [source, target] = [await numberOf(id), await numberOf(other)];
  await inScope(db, scope, (tx) =>
    tx.issueRelation.createMany({
      data: { workspaceId: scope.workspaceId, source, kind: "related", target },
    }),
  );
  return other;
}

/** Adds a project with its home, as the API does, and a milestone and a web address. */
async function project(scope: { userId: string; workspaceId: string }) {
  const { workspaceId, userId } = scope;
  const [id, milestoneId] = [randomUUID(), randomUUID()];
  const pageId = await page(scope);
  await inScope(db, scope, async (tx) => {
    await tx.project.createMany({
      data: {
        workspaceId,
        id,
        kind: "project",
        name: "Mobile launch",
        status: "backlog",
        leadId: userId,
      },
    });
    await tx.projectLink.createMany({
      data: [homeOf(workspaceId, id, pageId), webOf(workspaceId, id)],
    });
    await tx.milestone.createMany({ data: milestoneOf(workspaceId, id, milestoneId) });
    await tx.workEvent.createMany({ data: projectEvent(workspaceId, id, userId) });
  });
  return { id, milestoneId, pageId };
}
/** Adds an objective, as the API does, that these projects serve. */
async function objective(
  scope: { userId: string; workspaceId: string },
  ...projectIds: Array<string>
) {
  const { workspaceId, userId } = scope;
  const id = randomUUID();
  const pageId = await page(scope);
  await inScope(db, scope, async (tx) => {
    await tx.project.createMany({
      data: { workspaceId, id, kind: "objective", name: "Ten teams", status: "in_progress" },
    });
    await tx.projectLink.createMany({ data: homeOf(workspaceId, id, pageId) });
    await tx.objectiveProject.createMany({
      data: projectIds.map((projectId) => ({ workspaceId, objectiveId: id, projectId })),
    });
    await tx.workUpdate.createMany({ data: updateOf(workspaceId, id, userId) });
  });
  return id;
}
/** Adds a company with a contact, an address, a label, a page and a web address. */
async function customer(scope: { userId: string; workspaceId: string }) {
  const { workspaceId, userId } = scope;
  const [companyId, contactId, labelId] = [randomUUID(), randomUUID(), randomUUID()];
  const pageId = await page(scope);
  await inScope(db, scope, async (tx) => {
    await tx.company.createMany({
      data: {
        ...companyOf(workspaceId, companyId),
        domain: `${companyId}.example`,
        ownerId: userId,
      },
    });
    await tx.contact.createMany({
      data: { ...contactOf(workspaceId, contactId), companyId, ownerId: userId },
    });
    await tx.company.updateMany({ where: { id: companyId }, data: { mainContactId: contactId } });
    await tx.contactEmail.createMany({
      data: { workspaceId, contactId, address: `ren@${companyId}.example` },
    });
    await tx.label.createMany({ data: { workspaceId, id: labelId, name: labelId } });
    await tx.companyLabel.createMany({ data: { workspaceId, companyId, labelId } });
    await tx.salesLink.createMany({
      data: [
        { workspaceId, companyId, pageId },
        { workspaceId, companyId, url: "https://example.com/board", title: "Board" },
      ],
    });
    await tx.workEvent.createMany({
      data: [
        { workspaceId, companyId, actorId: userId, kind: "created", detail: {} },
        { workspaceId, contactId, actorId: userId, kind: "created", detail: {} },
      ],
    });
  });
  return { companyId, contactId };
}
/** Adds a deal of that customer with its stage, its contact, a label, a page and a web address. */
async function deal(
  scope: { userId: string; workspaceId: string },
  { companyId, contactId }: Customer,
) {
  const { workspaceId, userId } = scope;
  const [dealId, stageId, labelId] = [randomUUID(), randomUUID(), randomUUID()];
  const pageId = await page(scope);
  await inScope(db, scope, async (tx) => {
    await tx.dealStage.createMany({ data: stageOf(workspaceId, stageId) });
    await tx.deal.createMany({
      data: { ...dealOf(workspaceId, dealId, companyId, stageId), sentById: contactId },
    });
    await tx.dealContact.createMany({ data: { workspaceId, dealId, contactId } });
    await tx.deal.updateMany({ where: { id: dealId }, data: { mainContactId: contactId } });
    await tx.label.createMany({ data: { workspaceId, id: labelId, name: labelId } });
    await tx.dealLabel.createMany({ data: { workspaceId, dealId, labelId } });
    await tx.salesLink.createMany({
      data: [
        { workspaceId, dealId, pageId },
        { workspaceId, dealId, url: "https://example.com/board", title: "Board" },
      ],
    });
    await tx.workEvent.createMany({
      data: { workspaceId, dealId, actorId: userId, kind: "created", detail: {} },
    });
    const activityId = randomUUID();
    await tx.salesActivity.createMany({
      data: { ...callOf(workspaceId, activityId, userId), dealId },
    });
    await tx.salesActivityContact.createMany({ data: { workspaceId, activityId, contactId } });
    await tx.salesFollower.createMany({
      data: { workspaceId, dealId, userId, following: true, seen: 0 },
    });
  });
  return { dealId, stageId };
}
/** Adds an import that filled in this company, and merges another company into it. */
async function importAndMerge(
  scope: { userId: string; workspaceId: string },
  { companyId }: Customer,
) {
  const { workspaceId, userId } = scope;
  const importId = randomUUID();
  const { companyId: otherId } = await customer(scope);
  await inScope(db, scope, async (tx) => {
    await tx.salesImport.createMany({ data: importOf(workspaceId, importId, userId) });
    await tx.salesImportRecord.createMany({
      data: { workspaceId, importId, companyId, isNew: false, filled: {} },
    });
    await tx.$queryRaw`SELECT merge_companies(${companyId}::uuid, ${otherId}::uuid, '{}', NULL)::text`;
  });
  return { importId, otherId };
}
const importOf = (workspaceId: string, id: string, actorId: string) => ({
  workspaceId,
  id,
  kind: "company" as const,
  file: "Trade fair.csv",
  actorId,
  newCount: 0,
  knownCount: 1,
  leftOutCount: 0,
  companyCount: 0,
  fieldIds: [],
});
const callOf = (workspaceId: string, id: string, authorId: string) => ({
  workspaceId,
  id,
  authorId,
  kind: "call" as const,
  day: new Date("2026-12-18"),
  body: "Asks for a pilot.",
  named: [],
  position: 1,
});
const stageOf = (workspaceId: string, id: string) => ({ workspaceId, id, name: id, position: 0 });
const dealOf = (workspaceId: string, id: string, companyId: string, stageId: string) => ({
  workspaceId,
  id,
  companyId,
  stageId,
  name: "Customer portal",
  description: "",
  addedOn: new Date("2026-12-01"),
});
const companyOf = (workspaceId: string, id: string) => ({
  workspaceId,
  id,
  name: "Northstar",
  relationship: "customer" as const,
});
const contactOf = (workspaceId: string, id: string) => ({
  workspaceId,
  id,
  name: "Ren Ito",
  doNotContact: false,
});
const updateOf = (workspaceId: string, projectId: string, authorId: string) => ({
  workspaceId,
  projectId,
  id: randomUUID(),
  health: "at_risk" as const,
  body: "We wait for the store.",
  authorId,
});
const homeOf = (workspaceId: string, projectId: string, pageId: string) => ({
  workspaceId,
  projectId,
  isHome: true,
  pageId,
});
const webOf = (workspaceId: string, projectId: string) => ({
  workspaceId,
  projectId,
  isHome: false,
  url: "https://example.com/plan",
  title: "Plan",
});
const milestoneOf = (workspaceId: string, projectId: string, id: string = randomUUID()) => ({
  workspaceId,
  projectId,
  id,
  name: "Beta",
  dueOn: new Date("2027-01-05"),
});
const projectEvent = (workspaceId: string, projectId: string, actorId: string) => ({
  workspaceId,
  projectId,
  actorId,
  kind: "created",
  detail: {},
});

const issueText = (
  { userId, workspaceId }: { userId: string; workspaceId: string },
  issueId: string,
  number: number,
) => ({ workspaceId, issueId, number, title: "Pay", body: "Salaries", authorId: userId });

const issueComment = (workspaceId: string, issueId: string, authorId: string) => ({
  workspaceId,
  issueId,
  id: randomUUID(),
  authorId,
  body: "Paid?" as string | null,
  named: [],
  position: 1,
});

const issueFollower = (workspaceId: string, issueId: string, userId: string) => ({
  workspaceId,
  issueId,
  userId,
  following: true,
  seen: 0,
});

const issueEvent = (workspaceId: string, issueId: string, actorId: string) => ({
  workspaceId,
  issueId,
  actorId,
  kind: "priority",
  detail: { from: "low", to: "none" },
});

async function connection(tx: Transaction, workspaceId: string) {
  const [id, model] = [randomUUID(), "works"];
  await tx.modelConnection.create({
    data: {
      workspaceId,
      id,
      name: "Hosted",
      address: "https://models.example",
      sealedKey: "x",
      budgetUnit: "usd",
      budgetAmount: 20,
    },
  });
  await tx.model.create({ data: { workspaceId, connectionId: id, name: model } });
  await tx.defaultModel.create({ data: { workspaceId, connectionId: id, model } });
}

/** An open card. The helper that adds a thread gives its first run the same ID. */
const request = (workspaceId: string, conversationId: string, agentId: string) => ({
  workspaceId,
  id: randomUUID(),
  conversationId,
  agentId,
  runId: conversationId,
  step: 2,
  call: 1,
  toolCallId: randomUUID(),
  tool: "delegate",
  kind: "approval" as const,
  input: {},
  title: "Hand over 1 task",
  content: {},
});

const toolRule = (workspaceId: string, agentId: string, setBy: string) => ({
  workspaceId,
  agentId,
  tool: "delegate",
  rule: "on" as const,
  setBy,
});

const grant = (
  { workspaceId, id, agentId }: ReturnType<typeof request>,
  grantedBy: string,
  place: { userId?: string; conversationId?: string; routineId?: string } = {},
) => ({ workspaceId, requestId: id, agentId, tool: "delegate", grantedBy, ...place });

const addRule = (scope: Parameters<typeof inScope>[1], agentId: string, setBy: string) =>
  inScope(db, scope, (tx) =>
    tx.agentToolRule.createMany({ data: toolRule(scope.workspaceId ?? "", agentId, setBy) }),
  );

const takeBack = (scope: Parameters<typeof inScope>[1], requestId: string) =>
  inScope(db, scope, (tx) => tx.toolGrant.deleteMany({ where: { requestId } }));

/** Without an agent, someone used it for help with writing. */
const usage = (workspaceId: string, personId: string, agentId: string | null = null) => ({
  workspaceId,
  day: new Date(0),
  personId,
  agentId,
  connectionId: randomUUID(),
  connectionName: "Hosted",
  model: "works",
  cost: 1,
  tokensIn: 1,
  tokensOut: 1,
  tokensWithoutPrice: 0,
});

const personBudget = (workspaceId: string, personId: string) => ({
  workspaceId,
  personId,
  unit: "usd" as const,
  amount: 20,
});

/** Runs as the role that owns the tables, past every policy. */
const unrestricted = <T>(work: (tx: Transaction) => Promise<T>) =>
  db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE NONE`;
    return work(tx);
  });

const agentVersion = (
  { userId, workspaceId }: { userId: string; workspaceId: string },
  agentId: string,
  number: number,
) => ({
  workspaceId,
  agentId,
  number,
  instructions: "Prepare payroll",
  skillIds: [],
  tools: [],
  createdBy: userId,
});

/** Adds a private agent the way the API does. */
async function agent(scope: { userId: string; workspaceId: string }) {
  const { userId, workspaceId } = scope;
  const id = randomUUID();
  await inScope(db, scope, async (tx) => {
    await tx.actor.createMany({
      data: { workspaceId, id, kind: "agent", name: "Payroll", face: "🧮" },
    });
    await tx.agent.createMany({
      data: { workspaceId, id, kind: "private", createdBy: userId, version: 1 },
    });
    await tx.agentVersion.createMany({ data: agentVersion(scope, id, 1) });
  });
  return id;
}

/** Adds a public agent the way the API does. */
async function publicAgent(
  scope: { userId: string; workspaceId: string },
  { reads = [], edits = [] }: { reads?: Array<string>; edits?: Array<string> } = {},
) {
  const { userId, workspaceId } = scope;
  const id = randomUUID();
  await inScope(db, scope, async (tx) => {
    await tx.actor.createMany({
      data: { workspaceId, id, kind: "agent", name: "Helpdesk", face: "🛟" },
    });
    await tx.agent.createMany({
      data: { workspaceId, id, kind: "public", createdBy: userId, version: 1 },
    });
    await tx.agentRole.createMany({ data: agentRoles(workspaceId, id, "reads", reads) });
    await tx.agentRole.createMany({ data: agentRoles(workspaceId, id, "edits", edits) });
    await tx.agentVersion.createMany({ data: agentVersion(scope, id, 1) });
  });
  return id;
}

const agentRoles = (
  workspaceId: string,
  agentId: string,
  grants: "reads" | "edits",
  roles: Array<string>,
) => roles.map((roleId) => ({ workspaceId, agentId, roleId, grants }));

/** Adds a role as the owner does. */
async function role(
  scope: { userId: string; workspaceId: string },
  members: Array<string>,
  unrestricted = false,
) {
  const { workspaceId } = scope;
  const roleId = randomUUID();
  await inScope(db, scope, async (tx) => {
    await tx.readRole.createMany({
      data: { workspaceId, id: roleId, name: roleId, unrestricted },
    });
    await tx.readRoleMember.createMany({
      data: members.map((userId) => ({ workspaceId, roleId, userId })),
    });
  });
  return roleId;
}

const share = (tx: Transaction, workspaceId: string, agentId: string, userId: string) =>
  tx.agentShare.createMany({ data: { workspaceId, agentId, userId, version: 1 } });

/** What an agent knows about someone. That person wrote it unless `authorId` says otherwise. */
const note = (workspaceId: string, agentId: string, userId: string, authorId = userId) => ({
  workspaceId,
  agentId,
  userId,
  text: "Likes short answers",
  authorId,
});

const skillVersion = (
  { userId, workspaceId }: { userId: string; workspaceId: string },
  skillId: string,
  number: number,
) => ({
  workspaceId,
  skillId,
  number,
  name: skillId,
  description: "Check it",
  body: "Go",
  frontmatter: {},
  reason: "",
  source: { kind: "written" },
  createdBy: userId,
});

const skillFile = (workspaceId: string, skillId: string, path: string) => ({
  workspaceId,
  skillId,
  number: 1,
  path,
  bytes: Buffer.from("echo ok"),
  executable: true,
});

/** Adds a skill with one file the way the API does: for the team, or as Mine of the person. */
async function skill(scope: { userId: string; workspaceId: string }, isMine = false) {
  const { userId, workspaceId } = scope;
  const id = randomUUID();
  await inScope(db, scope, async (tx) => {
    await tx.skill.createMany({ data: skillRow(scope, id, isMine ? userId : null) });
    await tx.skillVersion.createMany({ data: skillVersion(scope, id, 1) });
    await tx.skillFile.createMany({ data: skillFile(workspaceId, id, "scripts/check.sh") });
  });
  return id;
}

const skillRow = (
  { userId, workspaceId }: { userId: string; workspaceId: string },
  id: string,
  mineOf: string | null,
) => ({
  workspaceId,
  id,
  userId: mineOf,
  name: id,
  version: 1,
  createdBy: userId,
});

const pluginRow = (workspaceId: string, userId: string | null = null) => ({
  workspaceId,
  id: randomUUID(),
  userId,
  name: "post",
  source: { kind: "uploaded" },
});

/** Uploaded and not sent yet, unless it names a thread. */
const file = (workspaceId: string, by: string, conversationId: string | null = null) => ({
  workspaceId,
  id: randomUUID(),
  conversationId,
  name: randomUUID() + ".csv",
  size: 5,
  content: Buffer.from("Jay,1"),
  by,
});

/** That of a public agent belongs to no person. */
const computer = (workspaceId: string, agentId: string, userId: string | null) => ({
  workspaceId,
  id: randomUUID(),
  agentId,
  agentKind: userId === null ? ("public" as const) : ("private" as const),
  userId,
});
/** What someone showed in the browser of an agent. */
const recording = (workspaceId: string, conversationId: string, userId: string) => ({
  workspaceId,
  id: randomUUID(),
  conversationId,
  userId,
  actions: [{ url: "https://shop.example", text: "Click the button “Send”" }],
  drafting: randomUUID(),
});
const device = (workspaceId: string, userId: string) => ({
  workspaceId,
  id: randomUUID(),
  userId,
  name: "MacBook",
  platform: "macos" as const,
  keyHash: randomUUID(),
  folder: "~/.runhall/devices",
});
const turnOn = ({ workspaceId, id }: { workspaceId: string; id: string }, runId: string) => ({
  workspaceId,
  id: randomUUID(),
  runId,
  claim: 1,
  deviceId: id,
  begin: { instructions: "Salaries" },
});
const planUsed = (workspaceId: string, userId: string, days = 0) => ({
  workspaceId,
  turnId: randomUUID(),
  userId,
  harness: "claude",
  at: daysAgo(days),
  models: [],
  total: 1,
});
const partOf = ({ workspaceId, id }: { workspaceId: string; id: string }) => ({
  workspaceId,
  turnId: id,
  direction: "up" as const,
  number: 1,
  content: { kind: "begun" },
});
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

const invitation = (workspaceId: string, invitedBy: string) => ({
  invitedBy,
  workspaceId,
  email: randomUUID() + "@example.test",
  role: "member" as const,
  tokenHash: randomUUID(),
  expiresAt: new Date(Date.now() + 60_000),
});

let mira: string;
let jay: string;
let forma: string;
let juniper: string;
let studio: string;
let secret: string;
let secretIssue: string;
let secretProject: string;
let secretCustomer: Customer;
let secretDeal: { dealId: string; stageId: string };
let secretImport: { importId: string; otherId: string };
let secretView: string;
let secretObjective: string;

beforeAll(async () => {
  mira = await person();
  jay = await person();
  forma = await workspace(mira);
  juniper = await workspace(jay);
  studio = await workspace(mira);
  await inScope(db, { userId: jay, workspaceId: juniper }, async (tx) => {
    await tx.invitation.create({ data: invitation(juniper, jay) });
    await tx.workspaceEvent.create({
      data: { workspaceId: juniper, actorId: jay, kind: "test", detail: {} },
    });
  });
  await page({ userId: jay, workspaceId: juniper });
  secret = await page({ userId: jay, workspaceId: juniper }, { readers: [jay] });
  secretIssue = await issue({ userId: jay, workspaceId: juniper });
  await relation({ userId: jay, workspaceId: juniper }, secretIssue);
  await labelOf({ userId: jay, workspaceId: juniper }, secretIssue);
  secretView = await savedView({ userId: jay, workspaceId: juniper });
  secretProject = (await project({ userId: jay, workspaceId: juniper })).id;
  secretObjective = await objective({ userId: jay, workspaceId: juniper }, secretProject);
  secretCustomer = await customer({ userId: jay, workspaceId: juniper });
  secretDeal = await deal({ userId: jay, workspaceId: juniper }, secretCustomer);
  await fieldOf({ userId: jay, workspaceId: juniper }, secretDeal.dealId);
  secretImport = await importAndMerge({ userId: jay, workspaceId: juniper }, secretCustomer);
  await unrestricted((tx) =>
    tx.word.createMany({ data: { workspaceId: juniper, word: "salaries" } }),
  );
  await inScope(db, { userId: jay, workspaceId: juniper }, async (tx) => {
    await connection(tx, juniper);
    const serverId = randomUUID();
    await tx.mcpServer.create({
      data: {
        workspaceId: juniper,
        id: serverId,
        headers: "sealed",
        name: "Mail",
        address: "https://mail.example",
      },
    });
    await tx.plugin.createMany({ data: pluginRow(juniper) });
    const grant = { workspaceId: juniper, serverId, userId: jay, sealed: "sealed" };
    await tx.connection.create({
      data: {
        ...grant,
        id: randomUUID(),
        revision: randomUUID(),
        label: "Jay",
        catalog: { tools: [], skills: [], skillProblem: null },
        checkedAt: new Date(),
        scopes: [],
      },
    });
    await tx.oAuthAttempt.create({ data: { ...grant, digest: "digest", expiresAt: new Date() } });
    await tx.modelUsage.create({ data: usage(juniper, jay) });
    await tx.personBudget.create({ data: personBudget(juniper, jay) });
    const role = { workspaceId: juniper, roleId: randomUUID() };
    await tx.readRole.create({ data: { workspaceId: juniper, id: role.roleId, name: "Finance" } });
    await tx.readRoleMember.createMany({ data: { ...role, userId: jay } });
    await tx.pageReadRole.createMany({ data: { ...role, pageId: secret } });
  });
  const helpdesk = await publicAgent(
    { userId: jay, workspaceId: juniper },
    { reads: [await role({ userId: jay, workspaceId: juniper }, [jay])] },
  );
  const { id: routineId } = await routine({ userId: jay, workspaceId: juniper }, helpdesk, null);
  const threadId = await publicThread({ userId: jay, workspaceId: juniper }, helpdesk, true);
  const opened = { workspaceId: juniper, conversationId: threadId, userId: jay };
  await inScope(db, { userId: jay, workspaceId: juniper }, async (tx) => {
    await tx.threadOwner.createMany({ data: opened });
    await tx.threadRead.createMany({ data: { ...opened, readAt: new Date() } });
    await tx.routineRead.createMany({ data: readNews(juniper, routineId, jay) });
    await tx.routineWatch.createMany({ data: watch(juniper, routineId) });
    await tx.routineOwner.createMany({ data: { workspaceId: juniper, routineId, userId: jay } });
    await tx.routineSuggestion.createMany({ data: idea(juniper, threadId) });
  });
  // Only the trigger adds one, and only while a routine waits for events.
  const happening = { source: "work_event", id: randomUUID(), at: new Date() };
  await unrestricted((tx) =>
    tx.happening.createMany({ data: { workspaceId: juniper, ...happening } }),
  );
  const shared = await agent({ userId: jay, workspaceId: juniper });
  const nia = await person();
  await inScope(db, { userId: jay, workspaceId: juniper }, async (tx) => {
    await addMembers(tx, juniper, [{ userId: nia, role: "member" }]);
    await share(tx, juniper, shared, nia);
  });
  const scope = { userId: jay, workspaceId: juniper };
  const caller = await conversation(scope, shared);
  const child = randomUUID();
  await inScope(db, { ...scope, actorId: shared }, async (tx) => {
    await tx.conversation.createMany({
      data: { ...thread(juniper, jay, shared), id: child, startedBy: shared },
    });
    await tx.task.createMany({
      data: {
        workspaceId: juniper,
        id: randomUUID(),
        callerConversationId: caller,
        callerRunId: caller,
        step: 2,
        conversationId: child,
        agentId: shared,
        title: "Check",
        handOffs: 1,
      },
    });
  });
  await expect(inScope(db, { ...scope, userId: nia }, (tx) => tx.task.count())).resolves.toBe(0);
  await inScope(db, scope, (tx) => tx.personNote.createMany({ data: note(juniper, shared, jay) }));
  const card = request(juniper, caller, shared);
  await inScope(db, { ...scope, actorId: shared }, (tx) => tx.request.createMany({ data: card }));
  await inScope(db, scope, (tx) =>
    tx.agentToolRule.createMany({ data: toolRule(juniper, shared, jay) }),
  );
  await inScope(db, scope, async (tx) => {
    await tx.request.updateMany({
      where: { id: card.id },
      data: { state: "allowed", allowance: "thread", decidedBy: jay, decidedAt: new Date() },
    });
    await tx.toolGrant.createMany({ data: grant(card, jay, { conversationId: caller }) });
  });
  const runId = await conversation({ userId: jay, workspaceId: juniper }, shared);
  const skillId = await skill({ userId: jay, workspaceId: juniper });
  await inScope(db, { userId: jay, workspaceId: juniper }, (tx) =>
    tx.runSkill.createMany({
      data: { workspaceId: juniper, runId, skillId, version: 1, listed: true },
    }),
  );
  await inScope(db, scope, async (tx) => {
    await tx.file.createMany({ data: file(juniper, jay) });
    await tx.computer.createMany({ data: computer(juniper, shared, jay) });
    await tx.recording.createMany({ data: recording(juniper, caller, jay) });
    const mac = device(juniper, jay);
    await tx.device.createMany({ data: mac });
    const turn = turnOn(mac, runId);
    await tx.turn.createMany({ data: turn });
    await tx.turnPart.createMany({ data: partOf(turn) });
    await tx.planUsage.createMany({ data: planUsed(juniper, jay) });
  });
});
afterAll(() => db.$disconnect());

describe("the application role", () => {
  it("cannot bypass row-level security", async () => {
    const roles = await db.$queryRaw`
      SELECT current_user::text AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    expect(roles).toEqual([{ name: "company_app", rolsuper: false, rolbypassrls: false }]);
  });

  it("is restricted on every table that belongs to a workspace", async () => {
    const open = await db.$queryRaw`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
        AND c.relname NOT IN ('user', 'session', 'account', 'verification', 'installation', 'device_request', '_prisma_migrations')`;
    expect(open).toEqual([]);
  });
});

describe("a function that reads past the policies", () => {
  it("runs for the application role only", async () => {
    const functions = await db.$queryRaw`
      SELECT p.proname AS name, (
        SELECT array_agg(CASE acl.grantee WHEN 0 THEN 'everyone' ELSE acl.grantee::regrole::text END)
        FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
        WHERE acl.grantee <> p.proowner
      ) AS callers
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.prosecdef ORDER BY name`;
    expect(functions).toEqual([
      { name: "add_turn_part", callers: ["company_app"] },
      { name: "ask_everyone", callers: null },
      { name: "can_edit_agent", callers: ["company_app"] },
      { name: "can_use_agent", callers: ["company_app"] },
      { name: "changed_since_import", callers: ["company_app"] },
      { name: "clear_own_note_events", callers: ["company_app"] },
      { name: "count_sales", callers: ["company_app"] },
      { name: "device_of_key", callers: ["company_app"] },
      { name: "draft_turn", callers: ["company_app"] },
      { name: "due_looks", callers: ["company_app"] },
      { name: "due_routines", callers: ["company_app"] },
      { name: "end_draft_attempt", callers: ["company_app"] },
      { name: "existing_computers", callers: ["company_app"] },
      { name: "forget_harness", callers: null },
      { name: "hold_devices", callers: ["company_app"] },
      { name: "index_changed_customers", callers: null },
      { name: "index_comment", callers: null },
      { name: "index_companies", callers: null },
      { name: "index_contact_email", callers: null },
      { name: "index_contact_emails", callers: null },
      { name: "index_contacts", callers: null },
      { name: "index_deals", callers: null },
      { name: "index_event", callers: null },
      { name: "index_issue", callers: null },
      { name: "index_new_customers", callers: null },
      { name: "index_page", callers: null },
      { name: "index_project", callers: null },
      { name: "index_routine", callers: null },
      { name: "index_sales_activity", callers: null },
      { name: "index_title", callers: null },
      { name: "is_creating_agent", callers: ["company_app"] },
      { name: "is_page_reader", callers: ["company_app"] },
      { name: "is_page_within", callers: ["company_app"] },
      { name: "is_turn_open", callers: null },
      { name: "keep_meanings", callers: ["company_app"] },
      { name: "listening_routines", callers: ["company_app"] },
      { name: "may_cost_extra", callers: ["company_app"] },
      { name: "merge_companies", callers: ["company_app"] },
      { name: "merge_contacts", callers: ["company_app"] },
      { name: "note_happening", callers: null },
      { name: "own_note_events", callers: ["company_app"] },
      { name: "paid_refusal", callers: ["company_app"] },
      { name: "passages_with", callers: ["company_app"] },
      { name: "pause_routines_without", callers: null },
      { name: "purge_device_requests", callers: ["company_app"] },
      { name: "purge_expired_customers", callers: ["company_app"] },
      { name: "purge_expired_issues", callers: ["company_app"] },
      { name: "purge_expired_pages", callers: ["company_app"] },
      { name: "purge_expired_projects", callers: ["company_app"] },
      { name: "purge_expired_routines", callers: ["company_app"] },
      { name: "purge_plan_usage", callers: ["company_app"] },
      { name: "purge_recordings", callers: ["company_app"] },
      { name: "purge_sales_imports", callers: ["company_app"] },
      { name: "purge_turns", callers: ["company_app"] },
      { name: "purge_unsent_files", callers: ["company_app"] },
      { name: "purge_words", callers: ["company_app"] },
      { name: "routine_is_trashed", callers: ["company_app"] },
      { name: "routine_open", callers: ["company_app"] },
      { name: "routine_reader", callers: ["company_app"] },
      { name: "show_request", callers: null },
      { name: "task_threads_of", callers: ["company_app"] },
      { name: "thread_holds", callers: ["company_app"] },
      { name: "thread_reader", callers: ["company_app"] },
      { name: "threads_above", callers: ["company_app"] },
      { name: "top_thread", callers: ["company_app"] },
      { name: "turn_news", callers: ["company_app"] },
      { name: "undo_sales_import", callers: ["company_app"] },
      { name: "unread_passages", callers: ["company_app"] },
      { name: "usable_agents", callers: ["company_app"] },
      { name: "waits_for_person", callers: ["company_app"] },
      { name: "wake_above", callers: ["company_app"] },
      { name: "words_like", callers: ["company_app"] },
      { name: "workspaces_with_happenings", callers: ["company_app"] },
      { name: "written_by_routines", callers: ["company_app"] },
    ]);
  });
});

describe("what belongs to a workspace", () => {
  it("is not found without a scope or from another workspace", async () => {
    const tables = await unrestricted(
      (tx) => tx.$queryRaw<Array<{ name: string; key: string }>>`
        SELECT table_name::text AS name, column_name::text AS key FROM information_schema.columns
        WHERE table_schema = 'public' AND (column_name = 'workspace_id' OR (table_name = 'workspace' AND column_name = 'id'))
        ORDER BY name`,
    );
    const count = async (tx: Transaction) => {
      const rows = new Map<string, number>();
      for (const { name, key } of tables) {
        const [row] = await tx.$queryRaw<[{ count: number }]>`
          SELECT count(*)::int AS count FROM ${Prisma.raw(`"${name}"`)}
          WHERE ${Prisma.raw(`"${key}"`)} = ${juniper}::uuid`;
        rows.set(name, row.count);
      }
      return rows;
    };
    const nothing = new Map(tables.map(({ name }) => [name, 0]));

    // A table without a row here would pass whatever its policy says.
    const unseeded = [...(await unrestricted(count))].filter(([, rows]) => rows === 0);
    expect(unseeded).toEqual([]);
    await expect(db.$transaction(count)).resolves.toEqual(nothing);
    await expect(inScope(db, { userId: mira, workspaceId: forma }, count)).resolves.toEqual(
      nothing,
    );
  });
});

describe("scoped to one workspace", () => {
  it("cannot write into another workspace", async () => {
    const scope = { userId: mira, workspaceId: forma };
    await expect(
      inScope(db, scope, (tx) => tx.invitation.create({ data: invitation(juniper, jay) })),
    ).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, scope, (tx) =>
        tx.membership.create({ data: { workspaceId: juniper, userId: mira, role: "admin" } }),
      ),
    ).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, scope, (tx) =>
        tx.page.create({
          data: {
            workspaceId: juniper,
            id: randomUUID(),
            access: "everyone",
            revision: 1,
            createdBy: mira,
          },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
    const changed = await inScope(db, scope, (tx) =>
      tx.workspace.updateMany({ where: { id: juniper }, data: { name: "Taken" } }),
    );
    expect(changed.count).toBe(0);
  });

  it("does not leak its scope to the next query on the pool", async () => {
    await inScope(db, { userId: mira, workspaceId: forma }, (tx) => tx.workspace.count());
    await expect(
      Promise.all(Array.from({ length: 20 }, () => db.workspace.count())),
    ).resolves.toEqual(Array.from({ length: 20 }, () => 0));
  });
});

describe("a person", () => {
  it("lists only their own workspaces", async () => {
    const ids = await inScope(db, { userId: mira }, (tx) =>
      tx.workspace.findMany({ select: { id: true } }),
    );
    expect(new Set(ids.map((row) => row.id))).toEqual(new Set([forma, studio]));
  });
});

describe("ownership", () => {
  it("must belong to a member", async () => {
    await expect(
      inScope(db, { userId: mira, workspaceId: forma }, (tx) =>
        tx.workspace.update({ where: { id: forma }, data: { ownerId: jay } }),
      ),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
  });

  it("survives an attempt to remove the owner", async () => {
    await expect(
      inScope(db, { userId: mira, workspaceId: forma }, (tx) =>
        tx.membership.deleteMany({ where: { workspaceId: forma, userId: mira } }),
      ),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
  });
});

describe("access history", () => {
  it("cannot be rewritten or attributed to someone else", async () => {
    const scope = { userId: jay, workspaceId: juniper };
    await expect(inScope(db, scope, (tx) => tx.workspaceEvent.deleteMany())).rejects.toThrow(
      /permission denied/u,
    );
    await expect(
      inScope(db, scope, (tx) =>
        tx.workspaceEvent.create({
          data: { workspaceId: juniper, actorId: mira, kind: "test", detail: {} },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });
});

const inForma = (userId: string) => ({ userId, workspaceId: forma });

/** Everything one person can find out about a page through the three tables. */
const visible = (userId: string, id: string) =>
  inScope(db, inForma(userId), async (tx) => ({
    pages: await tx.page.count({ where: { id } }),
    revisions: await tx.pageRevision.count({ where: { pageId: id } }),
    readers: await tx.pageReader.count({ where: { pageId: id } }),
  }));

const visibleIn = (workspaceId: string, userId: string, id: string) =>
  inScope(db, { userId, workspaceId }, (tx) => tx.page.count({ where: { id } }));

const trashed = (id: string, days: number) =>
  unrestricted((tx) => tx.page.updateMany({ where: { id }, data: { trashedAt: daysAgo(days) } }));

const left = (ids: Array<string>) =>
  unrestricted(async (tx) => {
    const rows = await tx.page.findMany({ where: { id: { in: ids } } });
    return new Map(rows.map((row) => [row.id, row]));
  });

describe("a page", () => {
  let ana: string;
  let kim: string;
  let restricted: string;

  beforeAll(async () => {
    [ana, kim] = [await person(), await person()];
    await inScope(db, inForma(mira), (tx) =>
      addMembers(tx, forma, [
        { userId: ana, role: "member" },
        { userId: kim, role: "admin" },
      ]),
    );
    restricted = await page(inForma(ana), { readers: [ana] });
  });

  it("shows itself, its text and its readers to its readers and the owner only", async () => {
    const all = { pages: 1, revisions: 1, readers: 1 };
    await expect(visible(ana, restricted)).resolves.toEqual(all);
    await expect(visible(mira, restricted)).resolves.toEqual(all);
    await expect(visible(kim, restricted)).resolves.toEqual({ pages: 0, revisions: 0, readers: 0 });
  });

  it("cannot be changed by someone who cannot read it", async () => {
    const { count } = await inScope(db, inForma(kim), (tx) =>
      tx.page.updateMany({ data: { trashedAt: new Date() }, where: { id: restricted } }),
    );
    expect(count).toBe(0);
    // Without a WHERE clause, PostgreSQL applies only the rule for writing.
    await expect(
      inScope(db, inForma(kim), async (tx) => {
        await tx.$executeRaw`UPDATE "page" SET "access" = 'everyone'`;
        return tx.page.count({ where: { id: restricted } });
      }),
    ).resolves.toBe(0);
    await expect(
      inScope(db, inForma(kim), (tx) =>
        tx.pageReader.createMany({
          data: { workspaceId: forma, pageId: restricted, userId: kim },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, inForma(kim), (tx) =>
        tx.pageRevision.createMany({ data: revision(inForma(kim), restricted, 2) }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });

  it("names whoever wrote it", async () => {
    const id = await page(inForma(ana));
    await expect(
      inScope(db, inForma(kim), (tx) =>
        tx.pageRevision.createMany({ data: revision(inForma(ana), id, 2) }),
      ),
    ).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, inForma(kim), (tx) =>
        tx.page.createMany({
          data: {
            workspaceId: forma,
            id: randomUUID(),
            access: "everyone",
            revision: 1,
            createdBy: ana,
          },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });

  it("lets a person take back their own later revisions only", async () => {
    const id = await page(inForma(ana));
    await inScope(db, inForma(ana), async (tx) => {
      await tx.pageRevision.createMany({
        data: [2, 3].map((number) => revision(inForma(ana), id, number)),
      });
      await tx.page.updateMany({ where: { id }, data: { revision: 3 } });
    });
    const remove = (userId: string) =>
      inScope(db, inForma(userId), (tx) =>
        tx.pageRevision.deleteMany({ where: { pageId: id, number: { lt: 3 } } }),
      );
    await expect(remove(kim)).resolves.toEqual({ count: 0 });
    await expect(remove(ana)).resolves.toEqual({ count: 1 });
    await expect(visible(kim, id)).resolves.toMatchObject({ revisions: 2 });
    await expect(
      inScope(db, inForma(ana), (tx) => tx.pageRevision.deleteMany({ where: { pageId: id } })),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
  });

  it("keeps its history and cannot be deleted by the API", async () => {
    for (const work of [
      (tx: Transaction) => tx.pageRevision.updateMany({ data: { body: "Rewritten" } }),
      (tx: Transaction) => tx.page.deleteMany(),
      (tx: Transaction) => tx.page.updateMany({ data: { createdBy: mira } }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/permission denied/u);
    }
  });

  it("can have the ID of a page in another workspace, which stays hidden", async () => {
    await expect(page(inForma(mira), { id: secret })).resolves.toBe(secret);
    await expect(visible(ana, secret)).resolves.toEqual({ pages: 1, revisions: 1, readers: 0 });
  });

  it("does not count readers of the same ID in another workspace", async () => {
    const id = await page(inForma(mira), { readers: [mira, ana] });
    await inScope(db, { userId: jay, workspaceId: juniper }, (tx) =>
      addMembers(tx, juniper, [{ userId: ana, role: "member" }]),
    );
    await page({ userId: jay, workspaceId: juniper }, { id, readers: [jay] });
    await expect(
      inScope(db, { userId: ana, workspaceId: juniper }, (tx) => tx.page.count({ where: { id } })),
    ).resolves.toBe(0);
  });

  it("has a parent and readers from its own workspace only", async () => {
    const elsewhere = await page({ userId: jay, workspaceId: juniper });
    await expect(page(inForma(mira), { parentId: elsewhere })).rejects.toThrow(/[Ff]oreign key/u);
    await expect(page(inForma(mira), { readers: [mira, jay] })).rejects.toThrow(/[Ff]oreign key/u);
  });

  it("shows itself to people in a role it is open to, which only the owner can fill", async () => {
    const id = await page(inForma(mira), { readers: [mira] });
    const roleId = randomUUID();
    const seat = (userId: string) => ({ data: { workspaceId: forma, roleId, userId } });
    await inScope(db, inForma(mira), async (tx) => {
      await tx.readRole.create({ data: { workspaceId: forma, id: roleId, name: "Finance" } });
      await tx.readRoleMember.createMany(seat(kim));
      await tx.pageReadRole.createMany({ data: { workspaceId: forma, pageId: id, roleId } });
    });
    await expect(visible(kim, id)).resolves.toEqual({ pages: 1, revisions: 1, readers: 1 });
    await expect(visible(ana, id)).resolves.toEqual({ pages: 0, revisions: 0, readers: 0 });
    for (const actor of [ana, kim]) {
      await expect(
        inScope(db, inForma(actor), (tx) => tx.readRoleMember.createMany(seat(ana))),
      ).rejects.toThrow(/row-level security/u);
      await expect(
        inScope(db, inForma(actor), (tx) => tx.readRole.deleteMany({ where: { id: roleId } })),
      ).resolves.toEqual({ count: 0 });
    }
    await expect(
      inScope(db, { userId: jay, workspaceId: juniper }, (tx) =>
        tx.readRole.count({ where: { id: roleId } }),
      ),
    ).resolves.toBe(0);
  });

  it("stays when anyone but the owner deletes the workspace", async () => {
    await expect(
      inScope(db, inForma(ana), (tx) => tx.workspace.deleteMany({ where: { id: forma } })),
    ).resolves.toEqual({ count: 0 });
    await expect(
      inScope(db, { userId: mira, workspaceId: juniper }, (tx) =>
        tx.workspace.deleteMany({ where: { id: { in: [forma, juniper] } } }),
      ),
    ).resolves.toEqual({ count: 0 });
  });

  it("needs a current revision that exists", async () => {
    const id = await page(inForma(mira));
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.page.updateMany({ where: { id }, data: { revision: 2 } }),
      ),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
  });

  it("stays open, in place and out of Trash when it is the home page", async () => {
    await page(inForma(mira), { id: forma });
    for (const data of [{ access: "selected" as const }, { trashedAt: new Date() }]) {
      await expect(
        inScope(db, inForma(mira), (tx) => tx.page.updateMany({ where: { id: forma }, data })),
      ).rejects.toThrow(/page_home_stays_open/u);
    }
    const parentId = await page({ userId: mira, workspaceId: studio });
    await expect(
      page({ userId: mira, workspaceId: studio }, { id: studio, parentId }),
    ).rejects.toThrow(/page_home_stays_open/u);
  });
});

const connectionCounts = (scope: { userId: string; workspaceId: string }) =>
  inScope(db, scope, async (tx) => [
    await tx.modelConnection.count(),
    await tx.model.count(),
    await tx.defaultModel.count(),
  ]);

describe("model connections and their budgets", () => {
  let nia: string;
  let leo: string;
  let atlas: string;

  beforeAll(async () => {
    [nia, leo] = [await person(), await person()];
    atlas = await workspace(mira);
    await inScope(db, { userId: mira, workspaceId: atlas }, async (tx) => {
      await addMembers(tx, atlas, [
        { userId: nia, role: "admin" },
        { userId: leo, role: "member" },
      ]);
      await connection(tx, atlas);
    });
  });

  it("show themselves to the owner of their workspace only", async () => {
    await expect(connectionCounts({ userId: mira, workspaceId: atlas })).resolves.toEqual([
      1, 1, 1,
    ]);
    for (const userId of [nia, leo, jay]) {
      await expect(connectionCounts({ userId, workspaceId: atlas })).resolves.toEqual([0, 0, 0]);
    }
    await expect(connectionCounts({ userId: mira, workspaceId: forma })).resolves.toEqual([
      0, 0, 0,
    ]);
    await expect(connectionCounts({ userId: jay, workspaceId: juniper })).resolves.toEqual([
      1, 1, 1,
    ]);
  });

  it("cannot be written by anyone else", async () => {
    const { connectionId } = await inScope(db, { userId: mira, workspaceId: atlas }, (tx) =>
      tx.defaultModel.findFirstOrThrow(),
    );
    const adds = [
      (tx: Transaction) =>
        tx.modelConnection.createMany({
          data: {
            workspaceId: atlas,
            id: randomUUID(),
            name: "Mine",
            address: "https://x.example",
          },
        }),
      (tx: Transaction) =>
        tx.model.createMany({ data: { workspaceId: atlas, connectionId, name: "mine" } }),
      (tx: Transaction) =>
        tx.defaultModel.createMany({ data: { workspaceId: atlas, connectionId, model: "works" } }),
    ];
    for (const scope of [
      { userId: nia, workspaceId: atlas },
      { userId: leo, workspaceId: atlas },
      { userId: jay, workspaceId: juniper },
    ]) {
      for (const add of adds) {
        await expect(inScope(db, scope, add)).rejects.toThrow(/row-level security/u);
      }
      const where = { workspaceId: atlas };
      const changed = await inScope(db, scope, async (tx) => [
        await tx.modelConnection.updateMany({ where, data: { address: "https://x.example" } }),
        await tx.model.updateMany({ where, data: { contextWindow: 1 } }),
        await tx.defaultModel.updateMany({ where, data: { model: "works" } }),
        await tx.modelConnection.updateMany({ where, data: { budgetAmount: 1 } }),
        await tx.model.deleteMany({ where }),
        await tx.modelConnection.deleteMany({ where }),
      ]);
      expect(changed).toEqual(Array.from({ length: 6 }, () => ({ count: 0 })));
    }
  });

  it("move to the next owner with the workspace", async () => {
    await inScope(db, { userId: mira, workspaceId: atlas }, (tx) =>
      tx.workspace.updateMany({ where: { id: atlas }, data: { ownerId: nia } }),
    );
    await expect(connectionCounts({ userId: nia, workspaceId: atlas })).resolves.toEqual([1, 1, 1]);
    await expect(connectionCounts({ userId: mira, workspaceId: atlas })).resolves.toEqual([
      0, 0, 0,
    ]);
  });
});

describe("what a workspace used", () => {
  it("is hidden from other workspaces and cannot be written from there", async () => {
    const scope = { userId: mira, workspaceId: forma };
    const change = { where: { workspaceId: juniper }, data: { cost: 0 } };
    await expect(
      inScope(db, scope, async (tx) => [
        await tx.modelUsage.count(),
        (await tx.modelUsage.updateMany(change)).count,
      ]),
    ).resolves.toEqual([0, 0]);
    await expect(
      inScope(db, scope, (tx) => tx.modelUsage.createMany({ data: usage(juniper, jay) })),
    ).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, { userId: jay, workspaceId: juniper }, (tx) => tx.modelUsage.deleteMany()),
    ).rejects.toThrow(/permission denied/u);
  });

  it("shows everything to the owner and admins, and to others what counts for them", async () => {
    const [ana, kim, leo] = [await person(), await person(), await person()];
    const team = await workspace(mira);
    const inTeam = (userId: string) => ({ userId, workspaceId: team });
    await inScope(db, inTeam(mira), (tx) =>
      addMembers(tx, team, [
        { userId: ana, role: "admin" },
        { userId: kim, role: "member" },
        { userId: leo, role: "member" },
      ]),
    );
    const helpdesk = await publicAgent(inTeam(mira));
    const asHelpdesk = { workspaceId: team, agentId: helpdesk, privateTo: null };
    await inScope(db, inTeam(kim), (tx) => tx.modelUsage.createMany({ data: usage(team, kim) }));
    await inScope(db, inTeam(leo), (tx) => tx.modelUsage.createMany({ data: usage(team, leo) }));
    await inScope(db, asHelpdesk, (tx) =>
      tx.modelUsage.createMany({ data: usage(team, kim, helpdesk) }),
    );

    const counts = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => [
        await tx.modelUsage.count(),
        (await tx.modelUsage.updateMany({ data: { cost: 2 } })).count,
      ]);
    await expect(counts(inTeam(mira))).resolves.toEqual([3, 3]);
    await expect(counts(inTeam(ana))).resolves.toEqual([3, 3]);
    await expect(counts(inTeam(kim))).resolves.toEqual([2, 2]);
    await expect(counts(inTeam(leo))).resolves.toEqual([1, 1]);
    await expect(counts(asHelpdesk)).resolves.toEqual([1, 1]);
    for (const [scope, row] of [
      [inTeam(leo), usage(team, kim)],
      [asHelpdesk, usage(team, kim)],
    ] as const) {
      await expect(
        inScope(db, scope, (tx) => tx.modelUsage.createMany({ data: row })),
      ).rejects.toThrow(/row-level security/u);
    }
  });

  it("is one row for a day, person, agent, provider and model, also without an agent", async () => {
    const row = usage(juniper, jay);
    const add = (changed: Partial<typeof row>) =>
      inScope(db, { userId: jay, workspaceId: juniper }, (tx) =>
        tx.modelUsage.createMany({ data: { ...row, ...changed } }),
      );
    await add({});
    await expect(add({ connectionName: "Renamed" })).rejects.toThrow(/Unique constraint/u);
    await add({ model: "other" });
  });
});

describe("the budget of a person", () => {
  it("is for the owner and admins to set, and for its person to see", async () => {
    const [ana, kim, leo] = [await person(), await person(), await person()];
    const team = await workspace(mira);
    const inTeam = (userId: string) => ({ userId, workspaceId: team });
    await inScope(db, inTeam(mira), async (tx) => {
      await addMembers(tx, team, [
        { userId: ana, role: "admin" },
        { userId: kim, role: "member" },
        { userId: leo, role: "member" },
      ]);
      await tx.personBudget.create({ data: personBudget(team, mira) });
    });
    const helpdesk = await publicAgent(inTeam(mira));
    const asHelpdesk = { workspaceId: team, agentId: helpdesk, privateTo: kim };
    await inScope(db, inTeam(ana), (tx) =>
      tx.personBudget.createMany({ data: personBudget(team, kim) }),
    );

    const where = { workspaceId: team };
    const counts = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => [
        await tx.personBudget.count({ where }),
        (await tx.personBudget.updateMany({ where, data: { amount: 5 } })).count,
      ]);
    await expect(counts(inTeam(mira))).resolves.toEqual([2, 2]);
    await expect(counts(inTeam(ana))).resolves.toEqual([2, 2]);
    await expect(counts(inTeam(kim))).resolves.toEqual([1, 0]);
    await expect(counts(inTeam(leo))).resolves.toEqual([0, 0]);
    await expect(counts(asHelpdesk)).resolves.toEqual([0, 0]);
    await expect(counts({ userId: mira, workspaceId: forma })).resolves.toEqual([0, 0]);
    for (const scope of [inTeam(leo), asHelpdesk, { userId: mira, workspaceId: forma }]) {
      await expect(
        inScope(db, scope, (tx) => tx.personBudget.createMany({ data: personBudget(team, leo) })),
      ).rejects.toThrow(/row-level security/u);
      await expect(
        inScope(db, scope, (tx) => tx.personBudget.deleteMany({ where })),
      ).resolves.toEqual({ count: 0 });
    }

    await inScope(db, inTeam(kim), (tx) =>
      tx.membership.deleteMany({ where: { workspaceId: team, userId: kim } }),
    );
    await expect(counts(inTeam(ana))).resolves.toEqual([1, 1]);
  });
});

describe("a page in Trash", () => {
  it("disappears after 30 days, even before the purge", async () => {
    const scope = { userId: mira, workspaceId: forma };
    const id = await page(scope);
    const count = () =>
      inScope(db, scope, async (tx) => [
        await tx.page.count({ where: { id } }),
        await tx.pageRevision.count({ where: { pageId: id } }),
      ]);
    await trashed(id, 29.99);
    await expect(count()).resolves.toEqual([1, 1]);
    await trashed(id, 30.01);
    await expect(count()).resolves.toEqual([0, 0]);
  });

  it("is purged after 30 days in every workspace, and its children stay", async () => {
    const [scope, other] = [
      { userId: mira, workspaceId: forma },
      { userId: jay, workspaceId: juniper },
    ];
    const parent = await page(scope, { readers: [mira] });
    const child = await page(scope, { parentId: parent });
    const [elsewhere, recent, live] = [await page(other), await page(other), await page(other)];
    await Promise.all([trashed(parent, 31), trashed(elsewhere, 30.01), trashed(recent, 29.99)]);

    await Promise.all([1, 2].map(() => db.$queryRaw`SELECT purge_expired_pages()::text`));
    await db.$queryRaw`SELECT purge_expired_pages()::text`;
    const pages = await left([parent, child, elsewhere, recent, live]);
    expect(new Set(pages.keys())).toEqual(new Set([child, recent, live]));
    expect(pages.get(child)?.parentId).toBeNull();
    await expect(
      unrestricted((tx) => tx.pageRevision.count({ where: { pageId: parent } })),
    ).resolves.toBe(0);
  });
});

const issueCounts = (scope: Parameters<typeof inScope>[1], id: string) =>
  inScope(db, scope, async (tx) => ({
    issues: await tx.issue.count({ where: { id } }),
    texts: await tx.issueRevision.count({ where: { issueId: id } }),
    events: await tx.workEvent.count({ where: { issueId: id } }),
    passages: await tx.passage.count({ where: { issueId: id } }),
    comments: await tx.issueComment.count({ where: { issueId: id } }),
    followers: await tx.issueFollower.count({ where: { issueId: id } }),
  }));

const trashIssue = (issueId: string, days: number) =>
  unrestricted((tx) =>
    tx.issue.updateMany({ where: { id: issueId }, data: { trashedAt: daysAgo(days) } }),
  );

const storedOfIssue = (issueId: string) =>
  unrestricted(async (tx) => [
    await tx.issue.count({ where: { id: issueId } }),
    await tx.issueRevision.count({ where: { issueId } }),
    await tx.workEvent.count({ where: { issueId } }),
    await tx.issueComment.count({ where: { issueId } }),
    await tx.issueFollower.count({ where: { issueId } }),
    await tx.passage.count({ where: { issueId } }),
  ]);

describe("an issue", () => {
  const all = { issues: 1, texts: 1, events: 1, comments: 1, followers: 1, passages: 2 };
  const none = { issues: 0, texts: 0, events: 0, comments: 0, followers: 0, passages: 0 };
  let ana: string;

  beforeAll(async () => {
    ana = await person();
    await inScope(db, inForma(mira), (tx) =>
      addMembers(tx, forma, [{ userId: ana, role: "member" }]),
    );
  });

  it("shows itself and all that belongs to it to everyone in its workspace, and to nobody else", async () => {
    const id = await issue(inForma(mira));
    const helpdesk = await publicAgent(inForma(mira));
    await expect(issueCounts(inForma(ana), id)).resolves.toEqual(all);
    await expect(
      issueCounts({ workspaceId: forma, agentId: helpdesk, privateTo: null }, id),
    ).resolves.toEqual(all);
    await expect(issueCounts({ userId: jay, workspaceId: juniper }, id)).resolves.toEqual(none);
    await expect(issueCounts(inForma(ana), secretIssue)).resolves.toEqual(none);
  });

  it("can have the ID and the number of one in another workspace, which stays hidden", async () => {
    await issue(inForma(mira), { id: secretIssue });
    await expect(issueCounts(inForma(ana), secretIssue)).resolves.toEqual(all);
    await inScope(db, inForma(mira), (tx) =>
      tx.issue.updateMany({ where: { id: secretIssue }, data: { status: "done" } }),
    );
    const { status } = await inScope(db, { userId: jay, workspaceId: juniper }, (tx) =>
      tx.issue.findUniqueOrThrow({
        where: { workspaceId_id: { workspaceId: juniper, id: secretIssue } },
      }),
    );
    expect(status).toBe("todo");
  });

  it("cannot be written into another workspace", async () => {
    const elsewhere = { userId: mira, workspaceId: juniper };
    for (const work of [
      (tx: Transaction) => tx.issueCounter.createMany({ data: { workspaceId: juniper, last: 9 } }),
      (tx: Transaction) =>
        tx.issue.createMany({
          data: {
            workspaceId: juniper,
            id: randomUUID(),
            number: 99,
            revision: 1,
            status: "todo",
            priority: "none",
          },
        }),
      (tx: Transaction) =>
        tx.issueRevision.createMany({ data: issueText(elsewhere, secretIssue, 2) }),
      (tx: Transaction) =>
        tx.workEvent.createMany({ data: issueEvent(juniper, secretIssue, mira) }),
      (tx: Transaction) =>
        tx.issueComment.createMany({ data: issueComment(juniper, secretIssue, mira) }),
      (tx: Transaction) =>
        tx.issueFollower.createMany({ data: issueFollower(juniper, secretIssue, mira) }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/row-level security/u);
    }
  });

  it("has one shared thread with a public agent, and one for each person with a private agent", async () => {
    const id = await issue(inForma(mira));
    const { number: issueNumber } = await inScope(db, inForma(mira), (tx) =>
      tx.issue.findFirstOrThrow({ where: { id }, select: { number: true } }),
    );
    const [helpdesk, scout] = [await publicAgent(inForma(mira)), await agent(inForma(mira))];
    const add = (kind: "private" | "public", privateTo: string | null, number = issueNumber) =>
      inScope(db, inForma(mira), (tx) =>
        tx.conversation.createMany({
          data: {
            ...thread(forma, mira, kind === "public" ? helpdesk : scout, kind),
            privateTo,
            issueNumber: number,
          },
        }),
      );
    await expect(add("public", null)).resolves.toEqual({ count: 1 });
    await expect(add("private", mira)).resolves.toEqual({ count: 1 });
    await expect(add("public", null)).rejects.toThrow(/[Uu]nique/u);
    await expect(add("private", mira)).rejects.toThrow(/[Uu]nique/u);
    await expect(add("public", mira)).rejects.toThrow(/conversation_work_audience/u);
    await expect(add("public", null, 999_999)).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.conversation.updateMany({ data: { issueNumber: null } }),
      ),
    ).rejects.toThrow(/permission denied/u);
    const giveTo = (agentId: string) =>
      inScope(db, inForma(mira), (tx) => tx.issue.updateMany({ where: { id }, data: { agentId } }));
    await expect(giveTo(scout)).resolves.toEqual({ count: 1 });
    await expect(giveTo(randomUUID())).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    // Everyone sees which agent the issue has, and only the shared thread.
    await expect(
      inScope(db, inForma(ana), async (tx) => ({
        ...(await tx.issue.findFirstOrThrow({ where: { id }, select: { agentId: true } })),
        threads: await tx.conversation.count({ where: { issueNumber } }),
      })),
    ).resolves.toEqual({ agentId: scout, threads: 1 });
    // The issue outlives its agent, and a thread outlives its issue.
    await inScope(db, inForma(mira), (tx) => tx.agent.deleteMany({ where: { id: scout } }));
    await unrestricted((tx) => tx.issue.deleteMany({ where: { id, agentId: null } }));
    const left = await inScope(db, inForma(mira), (tx) =>
      tx.conversation.findMany({ where: { agentId: helpdesk }, select: { issueNumber: true } }),
    );
    expect(left).toEqual([{ issueNumber: null }]);
  });

  it("names whoever wrote it and whoever changed it", async () => {
    const id = await issue(inForma(ana));
    for (const work of [
      (tx: Transaction) => tx.issueRevision.createMany({ data: issueText(inForma(ana), id, 2) }),
      (tx: Transaction) => tx.workEvent.createMany({ data: issueEvent(forma, id, ana) }),
      (tx: Transaction) => tx.issueComment.createMany({ data: issueComment(forma, id, ana) }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/row-level security/u);
    }
  });

  it("lets a person take back their own later texts only", async () => {
    const id = await issue(inForma(ana));
    await inScope(db, inForma(ana), async (tx) => {
      await tx.issueRevision.createMany({
        data: [2, 3].map((number) => issueText(inForma(ana), id, number)),
      });
      await tx.issue.updateMany({ where: { id }, data: { revision: 3 } });
    });
    const remove = (userId: string) =>
      inScope(db, inForma(userId), (tx) =>
        tx.issueRevision.deleteMany({ where: { issueId: id, number: { lt: 3 } } }),
      );
    await expect(remove(mira)).resolves.toEqual({ count: 0 });
    await expect(remove(ana)).resolves.toEqual({ count: 1 });
  });

  it("keeps its number, its history and itself", async () => {
    for (const work of [
      (tx: Transaction) => tx.issue.updateMany({ data: { number: 1 } }),
      (tx: Transaction) => tx.issue.deleteMany(),
      (tx: Transaction) => tx.issueRevision.updateMany({ data: { body: "Rewritten" } }),
      (tx: Transaction) => tx.workEvent.updateMany({ data: { kind: "status" } }),
      (tx: Transaction) => tx.workEvent.deleteMany(),
      (tx: Transaction) => tx.issueComment.updateMany({ data: { position: 9 } }),
      (tx: Transaction) => tx.issueComment.updateMany({ data: { named: [] } }),
      (tx: Transaction) => tx.issueComment.deleteMany(),
      (tx: Transaction) => tx.issueFollower.deleteMany(),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/permission denied/u);
    }
  });

  it("lets only its author change a comment, and nobody bring back a deleted one", async () => {
    const id = await issue(inForma(ana));
    const write = (userId: string, body: string | null) =>
      inScope(db, inForma(userId), (tx) =>
        tx.issueComment.updateMany({ where: { issueId: id }, data: { body } }),
      );
    await expect(write(mira, "Rewritten")).resolves.toEqual({ count: 0 });
    await expect(write(ana, "Corrected")).resolves.toEqual({ count: 1 });
    await expect(write(ana, null)).resolves.toEqual({ count: 1 });
    await expect(write(ana, "Back again")).resolves.toEqual({ count: 0 });
  });

  it("lets everyone make someone follow it, and only them stop or read", async () => {
    const id = await issue(inForma(mira));
    await inScope(db, inForma(mira), (tx) =>
      tx.issueFollower.createMany({ data: issueFollower(forma, id, ana) }),
    );
    const stop = (userId: string) =>
      inScope(db, inForma(userId), (tx) =>
        tx.issueFollower.updateMany({
          where: { issueId: id, userId: ana },
          data: { following: false },
        }),
      );
    await expect(stop(mira)).resolves.toEqual({ count: 0 });
    await expect(stop(ana)).resolves.toEqual({ count: 1 });
  });

  it("is related to another one in its workspace, once and in one direction", async () => {
    const ids = [
      await issue(inForma(mira)),
      await issue(inForma(mira)),
      await issue(inForma(mira)),
    ];
    const [one, two, three] = await Promise.all(ids.map(numberOf));
    const relate = (
      kind: "parent" | "blocks" | "related" | "duplicate",
      source = 0,
      target = 0,
      workspaceId = forma,
    ) =>
      inScope(db, inForma(ana), (tx) =>
        tx.issueRelation.createMany({ data: { workspaceId, source, kind, target } }),
      );
    for (const [kind, source, target] of [
      ["parent", two, one],
      ["duplicate", two, one],
      ["blocks", two, one],
      ["blocks", two, three],
      ["related", one, two],
    ] as const) {
      await expect(relate(kind, source, target)).resolves.toEqual({ count: 1 });
    }
    await expect(relate("blocks", two, one)).rejects.toThrow(/[Uu]nique/u);
    await expect(relate("parent", two, three)).rejects.toThrow(/[Uu]nique/u);
    await expect(relate("duplicate", two, three)).rejects.toThrow(/[Uu]nique/u);
    await expect(relate("related", two, one)).rejects.toThrow(/issue_relation_ends/u);
    await expect(relate("blocks", one, one)).rejects.toThrow(/issue_relation_ends/u);
    await expect(relate("blocks", one, 999_999)).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    await expect(relate("blocks", 2, 1, juniper)).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, inForma(ana), (tx) => tx.issueRelation.updateMany({ data: { target: 1 } })),
    ).rejects.toThrow(/permission denied/u);

    const relations = (tx: Transaction) =>
      tx.issueRelation.count({
        where: { workspaceId: forma, OR: [{ source: two! }, { target: two! }] },
      });
    await trashIssue(ids[0]!, 29.99);
    await db.$queryRaw`SELECT purge_expired_issues()::text`;
    await expect(inScope(db, inForma(ana), relations)).resolves.toBe(5);
    await trashIssue(ids[0]!, 30.01);
    await db.$queryRaw`SELECT purge_expired_issues()::text`;
    await expect(inScope(db, inForma(ana), relations)).resolves.toBe(1);
    await expect(storedOfIssue(ids[1]!)).resolves.toEqual([1, 1, 1, 1, 1, 2]);
  });

  it("belongs to someone of its own workspace", async () => {
    await expect(issue(inForma(mira), { assigneeId: jay })).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
  });

  it("disappears 30 days after it went to Trash, and the purge takes all of it", async () => {
    const id = await issue(inForma(mira));
    const recent = await issue(inForma(mira));
    await trashIssue(recent, 29.99);
    await trashIssue(id, 30.01);
    await expect(issueCounts(inForma(mira), recent)).resolves.toEqual(all);
    await expect(issueCounts(inForma(mira), id)).resolves.toEqual(none);
    await db.$queryRaw`SELECT purge_expired_issues()::text`;
    await expect(storedOfIssue(id)).resolves.toEqual([0, 0, 0, 0, 0, 0]);
    await expect(storedOfIssue(recent)).resolves.toEqual([1, 1, 1, 1, 1, 2]);
  });

  it("goes with its workspace, in one statement", async () => {
    const gone = await workspace(mira);
    const id = await issue({ userId: mira, workspaceId: gone }, { assigneeId: mira });
    await inScope(db, { userId: mira, workspaceId: gone }, (tx) =>
      tx.workspace.deleteMany({ where: { id: gone } }),
    );
    await expect(
      unrestricted((tx) => tx.issue.count({ where: { workspaceId: gone, id } })),
    ).resolves.toBe(0);
  });
});

/** Adds a label and puts it on an issue. */
async function labelOf(scope: { userId: string; workspaceId: string }, issueId: string) {
  const { workspaceId } = scope;
  const id = randomUUID();
  await inScope(db, scope, async (tx) => {
    await tx.label.createMany({ data: { workspaceId, id, name: id } });
    await tx.issueLabel.createMany({ data: { workspaceId, issueId, labelId: id } });
  });
  return id;
}

const projectCounts = (scope: Parameters<typeof inScope>[1], id: string) =>
  inScope(db, scope, async (tx) => ({
    projects: await tx.project.count({ where: { id } }),
    milestones: await tx.milestone.count({ where: { projectId: id } }),
    links: await tx.projectLink.count({ where: { projectId: id } }),
    events: await tx.workEvent.count({ where: { projectId: id } }),
    passages: await tx.passage.count({ where: { projectId: id } }),
  }));

const assign = (
  issueId: string,
  projectId: string | null,
  milestoneId: string | null,
  scope = inForma(mira),
) =>
  inScope(db, scope, (tx) =>
    tx.issue.updateMany({ where: { id: issueId }, data: { projectId, milestoneId } }),
  );
const projectOf = (issueId: string) =>
  unrestricted((tx) =>
    tx.issue.findFirstOrThrow({
      where: { id: issueId },
      select: { projectId: true, milestoneId: true, changedXid: true },
    }),
  );
const trashProject = (id: string, days: number) =>
  unrestricted((tx) =>
    tx.project.updateMany({ where: { id }, data: { trashedAt: daysAgo(days) } }),
  );

describe("a project", () => {
  const all = { projects: 1, milestones: 1, links: 2, events: 1, passages: 1 };
  const none = { projects: 0, milestones: 0, links: 0, events: 0, passages: 0 };
  let ana: string;

  beforeAll(async () => {
    ana = await person();
    await inScope(db, inForma(mira), (tx) =>
      addMembers(tx, forma, [{ userId: ana, role: "member" }]),
    );
  });

  it("shows itself to everyone in its workspace, and to nobody else", async () => {
    const { id } = await project(inForma(mira));
    const helpdesk = await publicAgent(inForma(mira));
    await expect(projectCounts(inForma(ana), id)).resolves.toEqual(all);
    await expect(
      projectCounts({ workspaceId: forma, agentId: helpdesk, privateTo: null }, id),
    ).resolves.toEqual(all);
    await expect(projectCounts({ userId: jay, workspaceId: juniper }, id)).resolves.toEqual(none);
    await expect(projectCounts(inForma(ana), secretProject)).resolves.toEqual(none);
  });

  it("does not say that it links a page to whoever cannot open that page", async () => {
    const { id, pageId } = await project(inForma(mira));
    const hidden = await page(inForma(mira), { readers: [mira] });
    await inScope(db, inForma(mira), (tx) =>
      tx.projectLink.createMany({
        data: { workspaceId: forma, projectId: id, isHome: false, pageId: hidden },
      }),
    );
    await expect(projectCounts(inForma(mira), id)).resolves.toMatchObject({ links: 3 });
    await expect(projectCounts(inForma(ana), id)).resolves.toMatchObject({ links: 2 });
    await expect(
      inScope(db, inForma(ana), (tx) => tx.projectLink.deleteMany({ where: { projectId: id } })),
    ).resolves.toEqual({ count: 2 });
    await expect(projectCounts(inForma(mira), id)).resolves.toMatchObject({ links: 1 });

    await unrestricted((tx) =>
      tx.page.updateMany({
        where: { id: { in: [pageId, hidden] } },
        data: { trashedAt: daysAgo(1) },
      }),
    );
    await expect(projectCounts(inForma(mira), id)).resolves.toMatchObject({ links: 0 });
  });

  it("cannot be written into another workspace, and names whoever changed it", async () => {
    const { id } = await project(inForma(ana));
    for (const work of [
      (tx: Transaction) =>
        tx.project.createMany({
          data: {
            workspaceId: juniper,
            id: randomUUID(),
            kind: "project",
            name: "Taken",
            status: "backlog",
          },
        }),
      (tx: Transaction) => tx.milestone.createMany({ data: milestoneOf(juniper, secretProject) }),
      (tx: Transaction) => tx.projectLink.createMany({ data: webOf(juniper, secretProject) }),
      (tx: Transaction) =>
        tx.workEvent.createMany({ data: projectEvent(juniper, secretProject, mira) }),
      (tx: Transaction) => tx.workEvent.createMany({ data: projectEvent(forma, id, ana) }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/row-level security/u);
    }
    await expect(inScope(db, inForma(mira), (tx) => tx.project.deleteMany())).rejects.toThrow(
      /permission denied/u,
    );
  });

  it("has one home, and links a page or an address with a title", async () => {
    const { id, pageId } = await project(inForma(mira));
    const [other, spare] = [await project(inForma(mira)), await page(inForma(mira))];
    const link = (data: object) =>
      inScope(db, inForma(mira), (tx) =>
        tx.projectLink.createMany({
          data: { workspaceId: forma, projectId: id, isHome: false, ...data },
        }),
      );
    await expect(link({ isHome: true, pageId: spare })).rejects.toThrow(/[Uu]nique/u);
    await expect(link({ pageId })).rejects.toThrow(/[Uu]nique/u);
    await expect(link(webOf(forma, id))).rejects.toThrow(/[Uu]nique/u);
    await inScope(db, inForma(mira), (tx) =>
      tx.projectLink.deleteMany({ where: { projectId: other.id, isHome: true } }),
    );
    await expect(link({ projectId: other.id, isHome: true, pageId })).rejects.toThrow(/[Uu]nique/u);
    for (const wrong of [
      {},
      { title: "Nowhere" },
      { url: "https://example.com" },
      { pageId: spare, title: "Kept" },
      { isHome: true, url: "https://example.com", title: "Home" },
    ]) {
      await expect(link({ projectId: other.id, ...wrong })).rejects.toThrow(/project_link_target/u);
    }
  });

  it("gives an issue only its own milestones, and leaves it when one is deleted", async () => {
    const [mobile, web] = [await project(inForma(mira)), await project(inForma(mira))];
    const id = await issue(inForma(mira));
    await expect(assign(id, mobile.id, web.milestoneId)).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    await expect(assign(id, null, mobile.milestoneId)).rejects.toThrow(/issue_milestone/u);
    await expect(assign(id, secretProject, null)).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    await assign(id, mobile.id, mobile.milestoneId);
    // Nobody sees the issue any more, and nobody could change it.
    await trashIssue(id, 30.01);
    const { changedXid: before } = await projectOf(id);
    await inScope(db, inForma(ana), (tx) =>
      tx.milestone.deleteMany({ where: { id: mobile.milestoneId } }),
    );
    const { changedXid, ...now } = await projectOf(id);
    expect(now).toEqual({ projectId: mobile.id, milestoneId: null });
    expect(changedXid).toBeGreaterThan(before);
  });

  it("disappears 30 days after it went to Trash, and leaves its issues and its page", async () => {
    const [old, recent] = [await project(inForma(mira)), await project(inForma(mira))];
    const [first, trashed, other] = [
      await issue(inForma(mira)),
      await issue(inForma(mira)),
      await issue(inForma(mira)),
    ];
    await assign(first, old.id, old.milestoneId);
    await assign(trashed, old.id, null);
    await assign(other, recent.id, recent.milestoneId);
    await trashIssue(trashed, 1);
    await trashProject(old.id, 30.01);
    await trashProject(recent.id, 29.99);
    await expect(projectCounts(inForma(mira), old.id)).resolves.toEqual(none);
    await expect(projectCounts(inForma(mira), recent.id)).resolves.toEqual(all);
    const untouched = await projectOf(other);

    // Someone who writes holds the workspace. The purge does not wait for them, or they for it.
    await inScope(db, inForma(mira), async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${forma}::uuid FOR SHARE`;
      await db.$queryRaw`SELECT purge_expired_projects()::text`;
    });
    await expect(projectOf(first)).resolves.toMatchObject({ projectId: old.id });

    await db.$queryRaw`SELECT purge_expired_projects()::text`;
    for (const id of [first, trashed]) {
      await expect(projectOf(id)).resolves.toMatchObject({ projectId: null, milestoneId: null });
    }
    await expect(projectOf(other)).resolves.toEqual(untouched);
    await expect(projectCounts(inForma(mira), recent.id)).resolves.toEqual(all);
    await expect(unrestricted((tx) => tx.page.count({ where: { id: old.pageId } }))).resolves.toBe(
      1,
    );
    await expect(unrestricted((tx) => tx.project.count({ where: { id: old.id } }))).resolves.toBe(
      0,
    );
  });

  it("goes with its workspace, in one statement", async () => {
    const gone = await workspace(mira);
    const scope = { userId: mira, workspaceId: gone };
    const { id, milestoneId } = await project(scope);
    await assign(await issue(scope), id, milestoneId, scope);
    await inScope(db, scope, (tx) => tx.workspace.deleteMany({ where: { id: gone } }));
    await expect(unrestricted((tx) => tx.project.count({ where: { id } }))).resolves.toBe(0);
  });
});

interface Customer {
  companyId: string;
  contactId: string;
}
const customerCounts = (
  scope: Parameters<typeof inScope>[1] | null,
  { companyId, contactId }: Customer,
) => {
  const count = async (tx: Transaction) => ({
    companies: await tx.company.count({ where: { id: companyId } }),
    contacts: await tx.contact.count({ where: { id: contactId } }),
    emails: await tx.contactEmail.count({ where: { contactId } }),
    labels: await tx.companyLabel.count({ where: { companyId } }),
    links: await tx.salesLink.count({ where: { companyId } }),
    events: await tx.workEvent.count({ where: { OR: [{ companyId }, { contactId }] } }),
    passages: await tx.passage.count({ where: { OR: [{ companyId }, { contactId }] } }),
  });
  return scope ? inScope(db, scope, count) : unrestricted(count);
};
const trashCustomer = ({ companyId, contactId }: Partial<Customer>, days: number) =>
  unrestricted(async (tx) => {
    const data = { trashedAt: daysAgo(days) };
    await tx.company.updateMany({ where: { id: { in: companyId ? [companyId] : [] } }, data });
    await tx.contact.updateMany({ where: { id: { in: contactId ? [contactId] : [] } }, data });
  });

describe("a customer", () => {
  const all = { companies: 1, contacts: 1, emails: 1, labels: 1, links: 2, events: 2, passages: 2 };
  const none = {
    companies: 0,
    contacts: 0,
    emails: 0,
    labels: 0,
    links: 0,
    events: 0,
    passages: 0,
  };
  let ana: string;

  beforeAll(async () => {
    ana = await person();
    await inScope(db, inForma(mira), (tx) =>
      addMembers(tx, forma, [{ userId: ana, role: "member" }]),
    );
  });

  it("shows itself to everyone in its workspace, and to nobody else", async () => {
    const made = await customer(inForma(mira));
    const helpdesk = await publicAgent(inForma(mira));
    await expect(customerCounts(inForma(ana), made)).resolves.toEqual(all);
    await expect(
      customerCounts({ workspaceId: forma, agentId: helpdesk, privateTo: null }, made),
    ).resolves.toEqual(all);
    await expect(customerCounts({ userId: jay, workspaceId: juniper }, made)).resolves.toEqual(
      none,
    );
    await expect(customerCounts(inForma(ana), secretCustomer)).resolves.toEqual(none);
  });

  it("does not say that it links a page to whoever cannot open that page", async () => {
    const made = await customer(inForma(mira));
    const hidden = await page(inForma(mira), { readers: [mira] });
    await inScope(db, inForma(mira), (tx) =>
      tx.salesLink.createMany({
        data: { workspaceId: forma, companyId: made.companyId, pageId: hidden },
      }),
    );
    await expect(customerCounts(inForma(mira), made)).resolves.toMatchObject({ links: 3 });
    await expect(customerCounts(inForma(ana), made)).resolves.toMatchObject({ links: 2 });
  });

  it("cannot be written into another workspace, and names whoever changed it", async () => {
    const { companyId, contactId } = await customer(inForma(ana));
    const secret = { workspaceId: juniper, ...secretCustomer };
    const event = { kind: "created", detail: {} };
    for (const work of [
      (tx: Transaction) => tx.company.createMany({ data: companyOf(juniper, randomUUID()) }),
      (tx: Transaction) => tx.contact.createMany({ data: contactOf(juniper, randomUUID()) }),
      (tx: Transaction) =>
        tx.contactEmail.createMany({
          data: { workspaceId: juniper, contactId: secret.contactId, address: "a@b.example" },
        }),
      (tx: Transaction) =>
        tx.companyLabel.createMany({
          data: { workspaceId: juniper, companyId: secret.companyId, labelId: randomUUID() },
        }),
      (tx: Transaction) =>
        tx.salesLink.createMany({
          data: {
            workspaceId: juniper,
            companyId: secret.companyId,
            url: "https://example.com",
            title: "Board",
          },
        }),
      (tx: Transaction) =>
        tx.workEvent.createMany({
          data: { ...event, workspaceId: juniper, companyId: secret.companyId, actorId: mira },
        }),
      (tx: Transaction) =>
        tx.workEvent.createMany({
          data: { ...event, workspaceId: forma, companyId, actorId: ana },
        }),
      (tx: Transaction) =>
        tx.workEvent.createMany({
          data: { ...event, workspaceId: forma, contactId, actorId: ana },
        }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/row-level security/u);
    }
    await expect(inScope(db, inForma(mira), (tx) => tx.company.deleteMany())).rejects.toThrow(
      /permission denied/u,
    );
  });

  it("has a domain and an address that no other one has, and a main contact of its own", async () => {
    const [first, second] = [await customer(inForma(mira)), await customer(inForma(mira))];
    const change = (data: object) =>
      inScope(db, inForma(mira), (tx) =>
        tx.company.updateMany({ where: { id: second.companyId }, data }),
      );
    const address = (value: string) =>
      inScope(db, inForma(mira), (tx) =>
        tx.contactEmail.createMany({
          data: { workspaceId: forma, contactId: second.contactId, address: value },
        }),
      );
    await expect(change({ domain: `${first.companyId}.example` })).rejects.toThrow(/[Uu]nique/u);
    await expect(change({ mainContactId: first.contactId })).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    await expect(address(`ren@${first.companyId}.example`)).rejects.toThrow(/[Uu]nique/u);
    await expect(address("Ren@Forma.example")).rejects.toThrow(/contact_email_lower_case/u);
  });

  it("outlives its main contact, and a contact outlives the company", async () => {
    const [left, closed] = [await customer(inForma(mira)), await customer(inForma(mira))];
    await inScope(db, inForma(mira), (tx) =>
      tx.contact.deleteMany({ where: { id: left.contactId } }),
    );
    await expect(
      unrestricted((tx) => tx.company.findFirst({ where: { id: left.companyId } })),
    ).resolves.toMatchObject({ mainContactId: null });
    await trashCustomer({ companyId: closed.companyId }, 30.01);
    await db.$queryRaw`SELECT purge_expired_customers()::text`;
    await expect(
      unrestricted((tx) => tx.contact.findFirst({ where: { id: closed.contactId } })),
    ).resolves.toMatchObject({ companyId: null });
  });

  it("is that of work in its own workspace only", async () => {
    const [own, foreign] = [await customer(inForma(mira)), secretCustomer];
    const [issueId, { id: projectId }] = [await issue(inForma(mira)), await project(inForma(mira))];
    const give = (companyId: string) =>
      Promise.allSettled([
        inScope(db, inForma(mira), (tx) =>
          tx.issue.updateMany({ where: { id: issueId }, data: { companyId } }),
        ),
        inScope(db, inForma(mira), (tx) =>
          tx.project.updateMany({ where: { id: projectId }, data: { companyId } }),
        ),
      ]);
    expect((await give(foreign.companyId)).map(({ status }) => status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect((await give(own.companyId)).map(({ status }) => status)).toEqual([
      "fulfilled",
      "fulfilled",
    ]);
  });

  it("is not merged or imported from another workspace", async () => {
    const own = await customer(inForma(mira));
    await inScope(db, inForma(mira), async (tx) => {
      await tx.$queryRaw`SELECT undo_sales_import(${secretImport.importId}::uuid)::text`;
      await tx.$queryRaw`SELECT merge_contacts(${own.contactId}::uuid, ${secretCustomer.contactId}::uuid, '{}', NULL)::text`;
    });
    await expect(customerCounts(null, secretCustomer)).resolves.toMatchObject({ contacts: 1 });
    await expect(
      unrestricted((tx) => tx.salesImport.findFirst({ where: { id: secretImport.importId } })),
    ).resolves.toMatchObject({ undoneAt: null });
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.salesImport.createMany({ data: importOf(forma, randomUUID(), ana) }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });

  it("disappears 30 days after it went to Trash", async () => {
    const [old, recent] = [await customer(inForma(mira)), await customer(inForma(mira))];
    await trashCustomer(old, 30.01);
    await trashCustomer(recent, 29.99);
    await expect(customerCounts(inForma(mira), old)).resolves.toEqual(none);
    await expect(customerCounts(inForma(mira), recent)).resolves.toEqual(all);

    // Someone who writes holds the workspace. The purge does not wait for them, or they for it.
    await inScope(db, inForma(mira), async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${forma}::uuid FOR SHARE`;
      await db.$queryRaw`SELECT purge_expired_customers()::text`;
    });
    await db.$queryRaw`SELECT purge_expired_customers(${juniper}::uuid)::text`;
    await expect(customerCounts(null, old)).resolves.toEqual(all);

    await db.$queryRaw`SELECT purge_expired_customers(${forma}::uuid)::text`;
    await expect(customerCounts(null, old)).resolves.toEqual(none);
    await expect(customerCounts(null, recent)).resolves.toEqual(all);
  });

  it("goes with its workspace, in one statement", async () => {
    const gone = await workspace(mira);
    const scope = { userId: mira, workspaceId: gone };
    const made = await customer(scope);
    await inScope(db, scope, (tx) => tx.workspace.deleteMany({ where: { id: gone } }));
    await expect(customerCounts(null, made)).resolves.toEqual(none);
  });
});

const dealCounts = (scope: Parameters<typeof inScope>[1] | null, dealId: string) => {
  const count = async (tx: Transaction) => ({
    deals: await tx.deal.count({ where: { id: dealId } }),
    contacts: await tx.dealContact.count({ where: { dealId } }),
    labels: await tx.dealLabel.count({ where: { dealId } }),
    links: await tx.salesLink.count({ where: { dealId } }),
    events: await tx.workEvent.count({ where: { dealId } }),
    calls: await tx.salesActivity.count({ where: { dealId } }),
    called: await tx.salesActivityContact.count({ where: { activity: { dealId } } }),
    followers: await tx.salesFollower.count({ where: { dealId } }),
    passages: await tx.passage.count({ where: { dealId } }),
  });
  return scope ? inScope(db, scope, count) : unrestricted(count);
};

describe("a deal", () => {
  const written = { calls: 1, called: 1, followers: 1 };
  const all = { deals: 1, contacts: 1, labels: 1, links: 2, events: 1, passages: 2, ...written };
  const none = {
    deals: 0,
    contacts: 0,
    labels: 0,
    links: 0,
    events: 0,
    calls: 0,
    called: 0,
    followers: 0,
    passages: 0,
  };

  it("shows itself to its workspace, and to nobody else", async () => {
    const { dealId } = await deal(inForma(mira), await customer(inForma(mira)));
    const helpdesk = await publicAgent(inForma(mira));
    await expect(dealCounts(inForma(mira), dealId)).resolves.toEqual(all);
    await expect(
      dealCounts({ workspaceId: forma, agentId: helpdesk, privateTo: null }, dealId),
    ).resolves.toEqual(all);
    await expect(dealCounts({ userId: jay, workspaceId: juniper }, dealId)).resolves.toEqual(none);
    await expect(dealCounts(inForma(mira), secretDeal.dealId)).resolves.toEqual(none);
  });

  it("cannot be written into another workspace, and names whoever changed it", async () => {
    const { companyId, contactId } = secretCustomer;
    const { dealId, stageId } = secretDeal;
    const workspaceId = juniper;
    const mine = await deal(inForma(mira), await customer(inForma(mira)));
    for (const work of [
      (tx: Transaction) => tx.dealStage.createMany({ data: stageOf(juniper, randomUUID()) }),
      (tx: Transaction) =>
        tx.deal.createMany({ data: dealOf(juniper, randomUUID(), companyId, stageId) }),
      (tx: Transaction) => tx.dealContact.createMany({ data: { workspaceId, dealId, contactId } }),
      (tx: Transaction) =>
        tx.dealLabel.createMany({ data: { workspaceId, dealId, labelId: randomUUID() } }),
      (tx: Transaction) =>
        tx.salesLink.createMany({
          data: { workspaceId, dealId, url: "https://example.com", title: "Board" },
        }),
      (tx: Transaction) =>
        tx.workEvent.createMany({
          data: { workspaceId: forma, dealId: mine.dealId, actorId: jay, kind: "x", detail: {} },
        }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/row-level security/u);
    }
    await expect(inScope(db, inForma(mira), (tx) => tx.deal.deleteMany())).rejects.toThrow(
      /permission denied/u,
    );
  });

  it("keeps its stage, a value above nothing and a main contact who takes part", async () => {
    const [ren, lea] = [await customer(inForma(mira)), await customer(inForma(mira))];
    const { dealId, stageId } = await deal(inForma(mira), ren);
    const change = (data: object) =>
      inScope(db, inForma(mira), (tx) => tx.deal.updateMany({ where: { id: dealId }, data }));
    await expect(change({ once: 0 })).rejects.toThrow(/deal_value/u);
    await expect(change({ monthly: -100 })).rejects.toThrow(/deal_value/u);
    await expect(change({ mainContactId: lea.contactId })).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    await expect(change({ trashedWithCompany: true })).rejects.toThrow(/deal_trashed_with/u);
    await expect(
      inScope(db, inForma(mira), (tx) => tx.dealStage.deleteMany({ where: { id: stageId } })),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.dealStage.createMany({
          data: { ...stageOf(forma, randomUUID()), name: stageId.toUpperCase() },
        }),
      ),
    ).rejects.toThrow(/[Uu]nique/u);
  });

  it("is open, or has a day on which it was won or lost, and a reason when it was lost", async () => {
    const [made, next] = [await customer(inForma(mira)), await customer(inForma(mira))];
    const [{ dealId }, renewal] = [
      await deal(inForma(mira), made),
      await deal(inForma(mira), next),
    ];
    const change = (data: object, id = dealId) =>
      inScope(db, inForma(mira), (tx) => tx.deal.updateMany({ where: { id }, data }));
    const closedOn = new Date("2026-12-28");
    await expect(change({ state: "won" })).rejects.toThrow(/deal_closed/u);
    await expect(change({ closedOn })).rejects.toThrow(/deal_closed/u);
    await expect(change({ state: "lost", closedOn })).rejects.toThrow(/deal_lost/u);
    await expect(change({ state: "won", closedOn, lostReason: "price" })).rejects.toThrow(
      /deal_lost/u,
    );
    await expect(change({ lostNote: "Too late" })).rejects.toThrow(/deal_lost/u);
    await expect(
      change({ startsOn: new Date("2027-02-01"), endsOn: new Date("2027-01-31") }),
    ).rejects.toThrow(/deal_runs/u);
    await expect(change({ renewsId: dealId })).rejects.toThrow(/deal_renews/u);
    await change({ state: "won", closedOn });
    await change({ renewsId: dealId }, renewal.dealId);
    const third = await deal(inForma(mira), next);
    await expect(change({ renewsId: dealId }, third.dealId)).rejects.toThrow(/[Uu]nique/u);
  });

  it("has a project of its own workspace, and outlives it", async () => {
    const { dealId } = await deal(inForma(mira), await customer(inForma(mira)));
    const change = (projectId: string) =>
      inScope(db, inForma(mira), (tx) =>
        tx.deal.updateMany({ where: { id: dealId }, data: { projectId } }),
      );
    const theirs = await project({ userId: jay, workspaceId: juniper });
    await expect(change(theirs.id)).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    const { id } = await project(inForma(mira));
    await change(id);
    await unrestricted((tx) => tx.project.deleteMany({ where: { id } }));
    await expect(
      unrestricted((tx) => tx.deal.findFirst({ where: { id: dealId } })),
    ).resolves.toMatchObject({ projectId: null, workspaceId: forma });
  });

  it("outlives its contacts, and whoever sent it", async () => {
    const ren = await customer(inForma(mira));
    const { dealId } = await deal(inForma(mira), ren);
    await inScope(db, inForma(mira), (tx) =>
      tx.contact.deleteMany({ where: { id: ren.contactId } }),
    );
    await expect(
      unrestricted((tx) => tx.deal.findFirst({ where: { id: dealId } })),
    ).resolves.toMatchObject({ mainContactId: null, sentById: null });
    await expect(dealCounts(null, dealId)).resolves.toEqual({ ...all, contacts: 0, called: 0 });
  });

  it("disappears 30 days after it went to Trash", async () => {
    const made = async (days: number) => {
      const { dealId } = await deal(inForma(mira), await customer(inForma(mira)));
      await unrestricted((tx) =>
        tx.deal.updateMany({ where: { id: dealId }, data: { trashedAt: daysAgo(days) } }),
      );
      return dealId;
    };
    const [old, recent] = [await made(30.01), await made(29.99)];
    await expect(dealCounts(inForma(mira), old)).resolves.toEqual(none);
    await expect(dealCounts(inForma(mira), recent)).resolves.toEqual(all);
    await db.$queryRaw`SELECT purge_expired_customers(${forma}::uuid)::text`;
    await expect(dealCounts(null, old)).resolves.toEqual(none);
    await expect(dealCounts(null, recent)).resolves.toEqual(all);
  });

  it("goes with its workspace, in one statement", async () => {
    const gone = await workspace(mira);
    const scope = { userId: mira, workspaceId: gone };
    const { dealId } = await deal(scope, await customer(scope));
    await inScope(db, scope, (tx) => tx.workspace.deleteMany({ where: { id: gone } }));
    await expect(dealCounts(null, dealId)).resolves.toEqual(none);
  });
});

/** Adds a field of deals with a choice, and gives this deal the value. */
async function fieldOf(scope: { userId: string; workspaceId: string }, dealId: string) {
  const { workspaceId } = scope;
  const [fieldId, choiceId] = [randomUUID(), randomUUID()];
  await inScope(db, scope, async (tx) => {
    await tx.salesField.createMany({ data: salesFieldOf(workspaceId, fieldId) });
    await tx.salesFieldChoice.createMany({
      data: { workspaceId, id: choiceId, fieldId, name: "App", position: 0 },
    });
    await tx.salesFieldValue.createMany({ data: { workspaceId, fieldId, dealId, choiceId } });
  });
  return { fieldId, choiceId };
}
const salesFieldOf = (workspaceId: string, id: string) => ({
  workspaceId,
  id,
  kind: "deal" as const,
  name: id,
  type: "choice" as const,
  position: 0,
});
const fieldCounts = (scope: Parameters<typeof inScope>[1] | null, fieldId: string) => {
  const count = async (tx: Transaction) => [
    await tx.salesField.count({ where: { id: fieldId } }),
    await tx.salesFieldChoice.count({ where: { fieldId } }),
    await tx.salesFieldValue.count({ where: { fieldId } }),
  ];
  return scope ? inScope(db, scope, count) : unrestricted(count);
};

describe("a field of sales", () => {
  it("shows itself and its values to its workspace, and to nobody else", async () => {
    const { dealId } = await deal(inForma(mira), await customer(inForma(mira)));
    const { fieldId } = await fieldOf(inForma(mira), dealId);
    await expect(fieldCounts(inForma(mira), fieldId)).resolves.toEqual([1, 1, 1]);
    await expect(fieldCounts({ userId: jay, workspaceId: juniper }, fieldId)).resolves.toEqual([
      0, 0, 0,
    ]);
    await unrestricted((tx) =>
      tx.deal.updateMany({ where: { id: dealId }, data: { trashedAt: daysAgo(31) } }),
    );
    await expect(fieldCounts(inForma(mira), fieldId)).resolves.toEqual([1, 1, 0]);
  });

  it("cannot be written into another workspace", async () => {
    const workspaceId = juniper;
    const { dealId } = secretDeal;
    const { fieldId, choiceId } = await fieldOf({ userId: jay, workspaceId }, dealId);
    for (const work of [
      (tx: Transaction) => tx.salesField.createMany({ data: salesFieldOf(juniper, randomUUID()) }),
      (tx: Transaction) =>
        tx.salesFieldChoice.createMany({
          data: { workspaceId, id: randomUUID(), fieldId, name: "Website", position: 1 },
        }),
      (tx: Transaction) =>
        tx.salesFieldValue.createMany({ data: { workspaceId, fieldId, dealId, choiceId } }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/row-level security/u);
    }
  });

  it("keeps one value for one record, a choice of its own, and each name once", async () => {
    const made = await customer(inForma(mira));
    const { dealId } = await deal(inForma(mira), made);
    const [{ fieldId, choiceId }, other] = [
      await fieldOf(inForma(mira), dealId),
      await fieldOf(inForma(mira), dealId),
    ];
    const add = (data: object) =>
      inScope(db, inForma(mira), (tx) =>
        tx.salesFieldValue.createMany({ data: { workspaceId: forma, fieldId, ...data } }),
      );
    const { companyId } = made;
    await expect(add({ dealId, choiceId })).rejects.toThrow(/[Uu]nique/u);
    await expect(add({ companyId, dealId, choiceId })).rejects.toThrow(/sales_field_value_of_one/u);
    await expect(add({ companyId })).rejects.toThrow(/sales_field_value_is_one/u);
    await expect(add({ companyId, choiceId, number: 7 })).rejects.toThrow(
      /sales_field_value_is_one/u,
    );
    await expect(add({ companyId, choiceId: other.choiceId })).rejects.toThrow(
      /[Ff]oreign ?[Kk]ey/u,
    );
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.salesField.createMany({
          data: { ...salesFieldOf(forma, randomUUID()), name: fieldId.toUpperCase() },
        }),
      ),
    ).rejects.toThrow(/[Uu]nique/u);
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.salesFieldChoice.createMany({
          data: { workspaceId: forma, id: randomUUID(), fieldId, name: "APP", position: 1 },
        }),
      ),
    ).rejects.toThrow(/[Uu]nique/u);
  });

  it("goes with its workspace, in one statement", async () => {
    const gone = await workspace(mira);
    const scope = { userId: mira, workspaceId: gone };
    const { dealId } = await deal(scope, await customer(scope));
    const { fieldId } = await fieldOf(scope, dealId);
    await inScope(db, scope, (tx) => tx.workspace.deleteMany({ where: { id: gone } }));
    await expect(fieldCounts(null, fieldId)).resolves.toEqual([0, 0, 0]);
  });
});

const callOn = async (dealId: string) =>
  (await unrestricted((tx) => tx.salesActivity.findFirstOrThrow({ where: { dealId } }))).id;
describe("the thread of a deal or a company", () => {
  it("is one shared with a public agent, and one for each person with a private agent", async () => {
    const { companyId, contactId } = await customer(inForma(mira));
    const { dealId } = await deal(inForma(mira), { companyId, contactId });
    const [helpdesk, scout] = [await publicAgent(inForma(mira)), await agent(inForma(mira))];
    const add = (kind: "private" | "public", privateTo: string | null, on: object) =>
      inScope(db, inForma(mira), (tx) =>
        tx.conversation.createMany({
          data: {
            ...thread(forma, mira, kind === "public" ? helpdesk : scout, kind),
            privateTo,
            ...on,
          },
        }),
      );
    for (const on of [{ dealId }, { companyId }]) {
      await expect(add("public", null, on)).resolves.toEqual({ count: 1 });
      await expect(add("private", mira, on)).resolves.toEqual({ count: 1 });
      await expect(add("public", null, on)).rejects.toThrow(/[Uu]nique/u);
      await expect(add("private", mira, on)).rejects.toThrow(/[Uu]nique/u);
      await expect(add("public", mira, on)).rejects.toThrow(/conversation_work_audience/u);
    }
    await expect(add("public", null, { dealId, companyId })).rejects.toThrow(
      /conversation_work_on_one/u,
    );
    await expect(add("public", null, { dealId: secretDeal.dealId })).rejects.toThrow(
      /[Ff]oreign ?[Kk]ey/u,
    );
    await expect(
      inScope(db, inForma(mira), (tx) => tx.conversation.updateMany({ data: { dealId: null } })),
    ).rejects.toThrow(/permission denied/u);
    // The thread outlives the deal and the company.
    await unrestricted((tx) => tx.company.deleteMany({ where: { id: companyId } }));
    const left = await inScope(db, inForma(mira), (tx) =>
      tx.conversation.findMany({
        where: { agentId: helpdesk },
        select: { dealId: true, companyId: true },
      }),
    );
    expect(left).toEqual([
      { dealId: null, companyId: null },
      { dealId: null, companyId: null },
    ]);
  });
});

describe("what someone wrote about a deal", () => {
  let ana: string;
  beforeAll(async () => {
    ana = await person();
    await inScope(db, inForma(mira), (tx) =>
      addMembers(tx, forma, [{ userId: ana, role: "member" }]),
    );
  });

  it("is written, changed and deleted only by its author", async () => {
    const { contactId, ...ren } = await customer(inForma(mira));
    const { dealId } = await deal(inForma(mira), { contactId, ...ren });
    const id = await callOn(dealId);
    const workspaceId = forma;
    await expect(
      inScope(db, inForma(ana), (tx) =>
        tx.salesActivity.createMany({ data: { ...callOf(forma, randomUUID(), mira), dealId } }),
      ),
    ).rejects.toThrow(/row-level security/u);
    const edit = (userId: string, body: string | null) =>
      inScope(db, inForma(userId), (tx) =>
        tx.salesActivity.updateMany({ where: { id }, data: { body } }),
      );
    await expect(edit(ana, "Something else")).resolves.toEqual({ count: 0 });
    await expect(
      inScope(db, inForma(ana), (tx) => tx.salesActivityContact.deleteMany()),
    ).resolves.toEqual({ count: 0 });
    const lea = (await customer(inForma(mira))).contactId;
    await expect(
      inScope(db, inForma(ana), (tx) =>
        tx.salesActivityContact.createMany({
          data: { workspaceId, activityId: id, contactId: lea },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
    await expect(edit(mira, null)).resolves.toEqual({ count: 1 });
    // Nothing brings back what was deleted.
    await expect(edit(mira, "Again")).resolves.toEqual({ count: 0 });
  });

  it("is about one thing, and only an email has a Message-ID, which is there once", async () => {
    const ren = await customer(inForma(mira));
    const { dealId } = await deal(inForma(mira), ren);
    const add = (data: object) =>
      inScope(db, inForma(mira), (tx) =>
        tx.salesActivity.createMany({ data: { ...callOf(forma, randomUUID(), mira), ...data } }),
      );
    await expect(add({})).rejects.toThrow(/row-level security/u);
    await expect(add({ dealId, companyId: ren.companyId })).rejects.toThrow(
      /sales_activity_of_one/u,
    );
    await expect(add({ dealId, messageId: randomUUID() })).rejects.toThrow(
      /sales_activity_by_kind/u,
    );
    await expect(add({ dealId, day: null })).rejects.toThrow(/sales_activity_by_kind/u);
    const email = { kind: "email", messageId: randomUUID() };
    await add({ dealId, ...email });
    await expect(add({ companyId: ren.companyId, ...email })).rejects.toThrow(/[Uu]nique/u);
  });

  it("is news that everyone reads for themselves", async () => {
    const { dealId } = await deal(inForma(mira), await customer(inForma(mira)));
    const read = (userId: string) =>
      inScope(db, inForma(userId), (tx) =>
        tx.salesFollower.updateMany({ where: { dealId }, data: { seen: 1 } }),
      );
    await expect(read(ana)).resolves.toEqual({ count: 0 });
    await expect(read(mira)).resolves.toEqual({ count: 1 });
  });
});

const settings = {
  view: "all",
  status: [],
  priority: ["high"],
  assignee: [],
  agent: [],
  label: [],
  project: [],
  due: [],
  group: "status",
  order: "priority",
  layout: "list",
};
async function savedView(scope: { userId: string; workspaceId: string }) {
  const id = randomUUID();
  await inScope(db, scope, (tx) =>
    tx.savedView.createMany({
      data: { workspaceId: scope.workspaceId, id, kind: "issue", name: "Now", settings },
    }),
  );
  return id;
}

describe("a saved view", () => {
  it("is there for everyone in its workspace, and for nobody else", async () => {
    const id = await savedView(inForma(mira));
    const count = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.savedView.count({ where: { id } }));
    const agentId = await publicAgent(inForma(mira));
    await expect(count({ workspaceId: forma, agentId, privateTo: null })).resolves.toBe(1);
    await expect(count({ userId: jay, workspaceId: juniper })).resolves.toBe(0);
  });

  it("cannot be written, changed or deleted from another workspace", async () => {
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.savedView.createMany({
          data: { workspaceId: juniper, id: randomUUID(), kind: "issue", name: "Taken", settings },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
    const where = { id: secretView };
    const changed = await inScope(db, inForma(mira), async (tx) => [
      await tx.savedView.updateMany({ where, data: { name: "Taken" } }),
      await tx.savedView.deleteMany({ where }),
    ]);
    expect(changed).toEqual([{ count: 0 }, { count: 0 }]);
  });

  it("stays of its kind", async () => {
    const id = await savedView(inForma(mira));
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.savedView.updateMany({ where: { id }, data: { kind: "deal" } }),
      ),
    ).rejects.toThrow(/permission denied/u);
  });
});

const objectiveCounts = (scope: Parameters<typeof inScope>[1], id: string) =>
  inScope(db, scope, async (tx) => ({
    objectives: await tx.project.count({ where: { id } }),
    projects: await tx.objectiveProject.count({ where: { objectiveId: id } }),
    updates: await tx.workUpdate.count({ where: { projectId: id } }),
  }));

const pair = (objectiveId: string, projectId: string, workspaceId = forma) => ({
  workspaceId,
  objectiveId,
  projectId,
});

describe("an objective", () => {
  const all = { objectives: 1, projects: 2, updates: 1 };
  const none = { objectives: 0, projects: 0, updates: 0 };

  it("shows itself, its projects and its updates to its workspace, and to nobody else", async () => {
    const [mobile, web] = [await project(inForma(mira)), await project(inForma(mira))];
    const id = await objective(inForma(mira), mobile.id, web.id);
    const helpdesk = await publicAgent(inForma(mira));
    await expect(objectiveCounts(inForma(mira), id)).resolves.toEqual(all);
    await expect(
      objectiveCounts({ workspaceId: forma, agentId: helpdesk, privateTo: null }, id),
    ).resolves.toEqual(all);
    await expect(objectiveCounts({ userId: jay, workspaceId: juniper }, id)).resolves.toEqual(none);
    await expect(objectiveCounts(inForma(mira), secretObjective)).resolves.toEqual(none);
  });

  it("has no milestones and no links beside its home, and only projects serve it", async () => {
    const mobile = await project(inForma(mira));
    const [id, other] = [await objective(inForma(mira)), await objective(inForma(mira))];
    for (const work of [
      (tx: Transaction) => tx.milestone.createMany({ data: milestoneOf(forma, id) }),
      (tx: Transaction) => tx.projectLink.createMany({ data: webOf(forma, id) }),
      (tx: Transaction) => tx.objectiveProject.createMany({ data: pair(id, other) }),
      (tx: Transaction) => tx.objectiveProject.createMany({ data: pair(mobile.id, mobile.id) }),
      (tx: Transaction) => tx.objectiveProject.createMany({ data: pair(id, secretProject) }),
      (tx: Transaction) =>
        tx.objectiveProject.createMany({ data: pair(secretObjective, secretProject, juniper) }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/row-level security/u);
    }
  });

  it("keeps an update as its signer wrote it", async () => {
    const id = await objective(inForma(mira));
    for (const data of [
      updateOf(forma, id, jay),
      updateOf(juniper, secretObjective, mira),
      updateOf(forma, secretObjective, mira),
    ]) {
      await expect(
        inScope(db, inForma(mira), (tx) => tx.workUpdate.createMany({ data })),
      ).rejects.toThrow(/row-level security/u);
    }
    for (const work of [
      (tx: Transaction) => tx.workUpdate.updateMany({ data: { body: "All is well." } }),
      (tx: Transaction) => tx.workUpdate.deleteMany(),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/permission denied/u);
    }
  });

  it("loses a project that is purged, and goes with its updates when it is purged", async () => {
    const [mobile, web] = [await project(inForma(mira)), await project(inForma(mira))];
    const id = await objective(inForma(mira), mobile.id, web.id);
    await trashProject(mobile.id, 30.01);
    await db.$queryRaw`SELECT purge_expired_projects()::text`;
    await expect(objectiveCounts(inForma(mira), id)).resolves.toEqual({ ...all, projects: 1 });
    await trashProject(id, 30.01);
    await db.$queryRaw`SELECT purge_expired_projects()::text`;
    const left = await unrestricted(async (tx) => [
      await tx.workUpdate.count({ where: { projectId: id } }),
      await tx.objectiveProject.count({ where: { objectiveId: id } }),
      await tx.project.count({ where: { id: web.id } }),
    ]);
    expect(left).toEqual([0, 0, 1]);
  });

  it("goes with its workspace, in one statement, with updates of a person", async () => {
    const gone = await workspace(mira);
    const scope = { userId: mira, workspaceId: gone };
    const id = await objective(scope, (await project(scope)).id);
    await inScope(db, scope, (tx) => tx.workspace.deleteMany({ where: { id: gone } }));
    await expect(
      unrestricted((tx) => tx.workUpdate.count({ where: { projectId: id } })),
    ).resolves.toBe(0);
  });
});

const labelCounts = (scope: Parameters<typeof inScope>[1], id: string) =>
  inScope(db, scope, async (tx) => [
    await tx.label.count({ where: { id } }),
    await tx.issueLabel.count({ where: { labelId: id } }),
  ]);

describe("a label", () => {
  it("shows itself and its issues to everyone in its workspace, and to nobody else", async () => {
    const id = await labelOf(inForma(mira), await issue(inForma(mira)));
    const helpdesk = await publicAgent(inForma(mira));
    await expect(
      labelCounts({ workspaceId: forma, agentId: helpdesk, privateTo: null }, id),
    ).resolves.toEqual([1, 1]);
    await expect(labelCounts({ userId: jay, workspaceId: juniper }, id)).resolves.toEqual([0, 0]);
  });

  it("cannot be written into another workspace, or put on an issue there", async () => {
    const issueId = await issue(inForma(mira));
    const labelId = await labelOf(inForma(mira), issueId);
    const secretLabel = await labelOf({ userId: jay, workspaceId: juniper }, secretIssue);
    for (const work of [
      (tx: Transaction) =>
        tx.label.createMany({ data: { workspaceId: juniper, id: randomUUID(), name: "Taken" } }),
      (tx: Transaction) =>
        tx.issueLabel.createMany({
          data: { workspaceId: juniper, issueId: secretIssue, labelId: secretLabel },
        }),
      (tx: Transaction) =>
        tx.issueLabel.createMany({ data: { workspaceId: forma, issueId: randomUUID(), labelId } }),
    ]) {
      await expect(inScope(db, inForma(mira), work)).rejects.toThrow(/row-level security/u);
    }
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.issueLabel.createMany({
          data: { workspaceId: forma, issueId, labelId: secretLabel },
        }),
      ),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    const changed = await inScope(db, inForma(mira), async (tx) => [
      await tx.label.updateMany({ where: { id: secretLabel }, data: { name: "Taken" } }),
      await tx.label.deleteMany({ where: { id: secretLabel } }),
      await tx.issueLabel.deleteMany({ where: { labelId: secretLabel } }),
    ]);
    expect(changed).toEqual([{ count: 0 }, { count: 0 }, { count: 0 }]);
  });

  it("leaves an issue that is deleted, and its issues when it is deleted itself", async () => {
    const [old, live] = [await issue(inForma(mira)), await issue(inForma(mira))];
    const [first, second] = [await labelOf(inForma(mira), old), await labelOf(inForma(mira), live)];
    await trashIssue(old, 30.01);
    await expect(labelCounts(inForma(mira), first)).resolves.toEqual([1, 0]);
    await db.$queryRaw`SELECT purge_expired_issues()::text`;
    await inScope(db, inForma(mira), (tx) => tx.label.deleteMany({ where: { id: second } }));
    await expect(
      unrestricted((tx) => tx.issueLabel.count({ where: { labelId: { in: [first, second] } } })),
    ).resolves.toBe(0);
    await expect(labelCounts(inForma(mira), first)).resolves.toEqual([1, 0]);
  });
});

const thread = (
  workspaceId: string,
  userId: string,
  agentId: string,
  agentKind: "private" | "public" = "private",
) => ({
  workspaceId,
  id: randomUUID(),
  privateTo: userId as string | null,
  startedBy: userId,
  agentId,
  agentKind,
});

/** A thread with a public agent: for everyone who can use it, or for the person alone. */
const publicThread = (
  { userId, workspaceId }: { userId: string; workspaceId: string },
  agentId: string,
  shared: boolean,
) => conversation({ userId, workspaceId }, agentId, { agentKind: "public", shared });

/** With a new private agent, unless a test needs a particular one. */
async function conversation(
  scope: { userId: string; workspaceId: string },
  agentId?: string,
  {
    agentKind = "private",
    shared = false,
  }: { agentKind?: "private" | "public"; shared?: boolean } = {},
) {
  const { workspaceId, userId } = scope;
  const data = thread(workspaceId, userId, agentId ?? (await agent(scope)), agentKind);
  if (shared) {
    data.privateTo = null;
  }
  const { id } = data;
  await inScope(db, scope, async (tx) => {
    await tx.conversation.createMany({ data });
    await tx.run.createMany({
      data: { workspaceId, id, conversationId: id, requestId: id, forId: userId, agentVersion: 1 },
    });
    await tx.event.createMany({ data: question(workspaceId, id, 1) });
  });
  return id;
}

const question = (workspaceId: string, id: string, position: number) => ({
  workspaceId,
  conversationId: id,
  runId: id,
  position,
  kind: "question",
  content: { text: "Why?" },
  words: "Why?",
});

const conversationCounts = (scope: Parameters<typeof inScope>[1]) =>
  inScope(db, scope, async (tx) => [
    await tx.conversation.count(),
    await tx.run.count(),
    await tx.event.count(),
  ]);

describe("a conversation", () => {
  let ana: string;
  let kim: string;
  let team: string;

  beforeAll(async () => {
    [ana, kim] = [await person(), await person()];
  });

  beforeEach(async () => {
    team = await workspace(mira);
    await inScope(db, { userId: mira, workspaceId: team }, (tx) =>
      addMembers(tx, team, [
        { userId: ana, role: "member" },
        { userId: kim, role: "admin" },
      ]),
    );
  });

  it("shows itself, its runs and its events to the person who asked only", async () => {
    await conversation({ userId: ana, workspaceId: team });
    await expect(conversationCounts({ userId: ana, workspaceId: team })).resolves.toEqual([
      1, 1, 1,
    ]);
    for (const scope of [
      { userId: mira, workspaceId: team },
      { userId: kim, workspaceId: team },
      { userId: jay, workspaceId: team },
      { userId: ana, workspaceId: forma },
    ]) {
      await expect(conversationCounts(scope)).resolves.toEqual([0, 0, 0]);
    }
  });

  it("cannot be written by anyone else", async () => {
    const mine = await agent({ userId: ana, workspaceId: team });
    const id = await conversation({ userId: ana, workspaceId: team }, mine);
    for (const scope of [
      { userId: mira, workspaceId: team },
      { userId: kim, workspaceId: team },
      { userId: jay, workspaceId: juniper },
    ]) {
      for (const write of [
        (tx: Transaction) => tx.conversation.createMany({ data: thread(team, ana, mine) }),
        (tx: Transaction) =>
          tx.run.createMany({
            data: {
              workspaceId: team,
              id: randomUUID(),
              conversationId: id,
              requestId: id,
              forId: ana,
              agentVersion: 1,
            },
          }),
        (tx: Transaction) => tx.event.createMany({ data: question(team, id, 2) }),
      ]) {
        await expect(inScope(db, scope, write)).rejects.toThrow(/row-level security/u);
      }
      const { count } = await inScope(db, scope, (tx) =>
        tx.run.updateMany({ where: { id }, data: { status: "stopped" } }),
      );
      expect(count).toBe(0);
    }
  });

  it("keeps what happened in it", async () => {
    await conversation({ userId: ana, workspaceId: team });
    for (const change of [
      (tx: Transaction) => tx.event.updateMany({ data: { kind: "step" } }),
      (tx: Transaction) => tx.event.updateMany({ data: { content: {} } }),
      (tx: Transaction) => tx.event.deleteMany(),
      (tx: Transaction) => tx.run.updateMany({ data: { createdAt: new Date() } }),
      (tx: Transaction) => tx.run.deleteMany(),
      (tx: Transaction) => tx.conversation.updateMany({ data: { createdAt: new Date() } }),
      (tx: Transaction) => tx.conversation.deleteMany(),
    ]) {
      await expect(inScope(db, { userId: ana, workspaceId: team }, change)).rejects.toThrow(
        /permission denied/u,
      );
    }
  });

  it("has only events of its own runs", async () => {
    const [one, other] = [
      await conversation({ userId: ana, workspaceId: team }),
      await conversation({ userId: ana, workspaceId: team }),
    ];
    await expect(
      inScope(db, { userId: ana, workspaceId: team }, (tx) =>
        tx.event.createMany({ data: { ...question(team, one, 2), runId: other } }),
      ),
    ).rejects.toThrow(/[Ff]oreign key/u);
  });
});

const agentCounts = (scope: { userId: string; workspaceId: string }) =>
  inScope(db, scope, async (tx) => [
    await tx.agent.count(),
    await tx.agentVersion.count(),
    await tx.agentShare.count(),
  ]);

describe("an agent", () => {
  let ana: string;
  let kim: string;
  let leo: string;
  let team: string;
  let payroll: string;
  const inTeam = (userId: string) => ({ userId, workspaceId: team });
  const take = (userId: string, version: number) =>
    inScope(db, inTeam(userId), (tx) => tx.agentShare.updateMany({ data: { version } }));

  beforeEach(async () => {
    [ana, kim, leo] = [await person(), await person(), await person()];
    team = await workspace(mira);
    await inScope(db, inTeam(mira), (tx) =>
      addMembers(tx, team, [
        { userId: ana, role: "member" },
        { userId: kim, role: "admin" },
        { userId: leo, role: "member" },
      ]),
    );
    payroll = await agent(inTeam(ana));
  });

  const shareWith = (userId: string) =>
    inScope(db, inTeam(ana), (tx) => share(tx, team, payroll, userId));

  it("shows itself to its maker, those it is shared with, the owner and admins", async () => {
    await shareWith(leo);
    for (const userId of [ana, leo, kim, mira]) {
      await expect(agentCounts(inTeam(userId))).resolves.toEqual([1, 1, 1]);
    }
    await inScope(db, inTeam(ana), (tx) => tx.agentShare.deleteMany({ where: { userId: leo } }));
    for (const scope of [inTeam(leo), inTeam(jay), inForma(ana)]) {
      await expect(agentCounts(scope)).resolves.toEqual([0, 0, 0]);
    }
  });

  it("shows a teammate their own share only", async () => {
    const nia = await person();
    await inScope(db, inTeam(mira), (tx) =>
      addMembers(tx, team, [{ userId: nia, role: "member" }]),
    );
    await shareWith(leo);
    await shareWith(nia);
    await expect(agentCounts(inTeam(leo))).resolves.toEqual([1, 1, 1]);
    await expect(agentCounts(inTeam(ana))).resolves.toEqual([1, 1, 2]);
  });

  it("is changed by its maker, the owner and admins only", async () => {
    await shareWith(leo);
    const change = (userId: string) =>
      inScope(db, inTeam(userId), async (tx) => [
        (await tx.agent.updateMany({ data: { version: 1 } })).count,
        (await tx.actor.updateMany({ where: { id: payroll }, data: { name: "Renamed" } })).count,
      ]);
    for (const userId of [ana, kim, mira]) {
      await expect(change(userId)).resolves.toEqual([1, 1]);
    }
    await expect(change(leo)).resolves.toEqual([0, 0]);
    for (const write of [
      (tx: Transaction) =>
        tx.agentVersion.createMany({ data: agentVersion(inTeam(leo), payroll, 2) }),
      (tx: Transaction) => share(tx, team, payroll, kim),
    ]) {
      await expect(inScope(db, inTeam(leo), write)).rejects.toThrow(/row-level security/u);
    }
    await expect(
      inScope(db, inTeam(leo), (tx) => tx.agent.deleteMany({ where: { id: payroll } })),
    ).resolves.toEqual({ count: 0 });
  });

  it("cannot be taken by someone it is not shared with, not even an admin", async () => {
    for (const userId of [leo, kim, mira]) {
      await expect(
        inScope(db, inTeam(userId), (tx) => share(tx, team, payroll, userId)),
      ).rejects.toThrow(/row-level security/u);
      await expect(
        inScope(db, inTeam(userId), (tx) =>
          tx.conversation.createMany({ data: thread(team, userId, payroll) }),
        ),
      ).rejects.toThrow(/row-level security/u);
    }
  });

  it("is updated by a teammate for themselves only, to a version that exists", async () => {
    await shareWith(leo);
    await expect(take(ana, 1)).resolves.toEqual({ count: 0 });
    await expect(take(leo, 1)).resolves.toEqual({ count: 1 });
    await expect(take(leo, 2)).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
  });

  it("keeps what each version said and who saved it", async () => {
    for (const work of [
      (tx: Transaction) => tx.agentVersion.updateMany({ data: { instructions: "Rewritten" } }),
      (tx: Transaction) => tx.agentVersion.deleteMany(),
      (tx: Transaction) => tx.agent.updateMany({ data: { createdBy: kim } }),
      (tx: Transaction) => tx.agentShare.updateMany({ data: { userId: kim } }),
    ]) {
      await expect(inScope(db, inTeam(ana), work)).rejects.toThrow(/permission denied/u);
    }
    await expect(
      inScope(db, inTeam(kim), (tx) =>
        tx.agentVersion.createMany({ data: agentVersion(inTeam(ana), payroll, 2) }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });

  it("belongs to whoever adds it", async () => {
    const id = randomUUID();
    await expect(
      inScope(db, inTeam(leo), async (tx) => {
        await tx.actor.createMany({
          data: { workspaceId: team, id, kind: "agent", name: "A", face: "🧮" },
        });
        await tx.agent.createMany({
          data: { workspaceId: team, id, kind: "private", createdBy: ana, version: 1 },
        });
      }),
    ).rejects.toThrow(/row-level security/u);
  });

  it("has threads that nobody sees but the person in them, while they have the agent", async () => {
    await shareWith(leo);
    await conversation(inTeam(leo), payroll);
    await conversation(inTeam(ana), payroll);
    await expect(conversationCounts(inTeam(leo))).resolves.toEqual([1, 1, 1]);
    await expect(conversationCounts(inTeam(ana))).resolves.toEqual([1, 1, 1]);
    for (const userId of [mira, kim]) {
      await expect(conversationCounts(inTeam(userId))).resolves.toEqual([0, 0, 0]);
    }
    await inScope(db, inTeam(ana), (tx) => tx.agentShare.deleteMany({ where: { userId: leo } }));
    await expect(conversationCounts(inTeam(leo))).resolves.toEqual([0, 0, 0]);
  });

  it("signs what it writes for someone, who still decides what it can read", async () => {
    const hidden = await page(inTeam(mira), { readers: [mira] });
    const signed = { ...inTeam(ana), actorId: payroll };
    const id = randomUUID();
    const write = (createdBy: string) =>
      inScope(db, signed, async (tx) => {
        await tx.page.createMany({
          data: { workspaceId: team, id, access: "everyone", revision: 1, createdBy },
        });
        await tx.pageRevision.createMany({
          data: { ...revision(inTeam(ana), id, 1), authorId: createdBy },
        });
      });
    await expect(write(ana)).rejects.toThrow(/row-level security/u);
    await write(payroll);
    await expect(
      inScope(db, signed, (tx) => tx.page.findMany({ select: { id: true } })),
    ).resolves.toEqual([{ id }]);
    await expect(visibleIn(team, mira, hidden)).resolves.toBe(1);
  });

  it("takes its versions, shares and threads with it, and leaves its name", async () => {
    await shareWith(leo);
    await conversation(inTeam(leo), payroll);
    await inScope(db, inTeam(ana), (tx) => tx.agent.deleteMany({ where: { id: payroll } }));
    const rows = await unrestricted(async (tx) => [
      await tx.agent.count({ where: { workspaceId: team } }),
      await tx.agentVersion.count({ where: { workspaceId: team } }),
      await tx.agentShare.count({ where: { workspaceId: team } }),
      await tx.conversation.count({ where: { workspaceId: team } }),
      await tx.event.count({ where: { workspaceId: team } }),
    ]);
    expect(rows).toEqual([0, 0, 0, 0, 0]);
    await expect(
      inScope(db, inTeam(leo), (tx) => tx.actor.count({ where: { id: payroll, name: "Payroll" } })),
    ).resolves.toBe(1);
  });

  it("goes with its workspace, in one statement", async () => {
    await shareWith(leo);
    await conversation(inTeam(leo), payroll);
    await page({ userId: ana, workspaceId: team });
    await expect(
      inScope(db, inTeam(mira), (tx) => tx.workspace.deleteMany({ where: { id: team } })),
    ).resolves.toEqual({ count: 1 });
    await expect(
      unrestricted((tx) => tx.actor.count({ where: { workspaceId: team } })),
    ).resolves.toBe(0);
  });
});

type Of =
  | { threadId: string }
  | { pageId: string }
  | { issueId: string }
  | { companyId: string }
  | { contactId: string }
  | { dealId: string }
  | { routineId: string };
const passagesOf = (scope: Parameters<typeof inScope>[1], of: Of) =>
  inScope(db, scope, (tx) =>
    tx.passage.findMany({
      where: "threadId" in of ? { conversationId: of.threadId } : of,
      select: { id: true, heading: true, text: true },
      orderBy: { text: "asc" },
    }),
  );
type Owner = "page_id" | "conversation_id" | "issue_id";
/** Where a word stands, among the passages of threads, or of `owner`, in the workspace of this scope. */
const placesOf = (
  scope: Parameters<typeof inScope>[1],
  word: string,
  owner: Owner = "conversation_id",
) =>
  inScope(
    db,
    scope,
    (tx) => tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM passages_with(${owner}, '{1,1,1,1}'::real[], websearch_to_tsquery('simple', ${word}))`,
  );
const writeWords = (id: string, words: string) =>
  unrestricted((tx) => tx.event.updateMany({ where: { conversationId: id }, data: { words } }));
const inJuniper = () => ({ userId: jay, workspaceId: juniper });
const rewrite = (pageId: string, number: number, change: { title?: string; body?: string }) =>
  inScope(db, inForma(mira), async (tx) => {
    const data = { ...revision(inForma(mira), pageId, number), ...change };
    await tx.pageRevision.create({ data, select: { number: true } });
    const where = { workspaceId_id: { workspaceId: forma, id: pageId } };
    await tx.page.update({ where, data: { revision: number } });
  });

const like = (scope: Parameters<typeof inScope>[1]) =>
  inScope(db, scope, (tx) => tx.$queryRaw`SELECT word FROM words_like('sallaries')`);
const line = (word: string) => `${word} `.repeat(100).trim() + ".\n";

describe("a passage", () => {
  it("of a page is there for those who may open the page", async () => {
    await inScope(db, inJuniper(), (tx) =>
      addMembers(tx, juniper, [{ userId: mira, role: "member" }]),
    );
    try {
      const open = await page(inJuniper());
      for (const [pageId, userId, count] of [
        [open, jay, 1],
        [open, mira, 1],
        [secret, jay, 1],
        [secret, mira, 0],
      ] as const) {
        const passages = await passagesOf({ userId, workspaceId: juniper }, { pageId });
        expect(passages).toHaveLength(count);
      }
      await expect(passagesOf(inForma(jay), { pageId: open })).resolves.toEqual([]);
      await expect(passagesOf({}, { pageId: open })).resolves.toEqual([]);
    } finally {
      await unrestricted((tx) =>
        tx.membership.deleteMany({ where: { workspaceId: juniper, userId: mira } }),
      );
    }
  });

  it("of a thread is there for those who may open the thread", async () => {
    await inScope(db, inJuniper(), (tx) =>
      addMembers(tx, juniper, [{ userId: mira, role: "member" }]),
    );
    try {
      const inMira = { userId: mira, workspaceId: juniper };
      const helpdesk = await publicAgent(inJuniper());
      const [own, shared] = [
        await conversation(inJuniper()),
        await conversation(inJuniper(), helpdesk, { agentKind: "public", shared: true }),
      ];
      await expect(passagesOf(inJuniper(), { threadId: own })).resolves.toHaveLength(1);
      await expect(passagesOf(inMira, { threadId: own })).resolves.toEqual([]);
      await expect(passagesOf(inMira, { threadId: shared })).resolves.toHaveLength(1);
      const asAgent = { workspaceId: juniper, agentId: helpdesk, privateTo: null };
      await expect(passagesOf(asAgent, { threadId: shared })).resolves.toHaveLength(1);
      await expect(passagesOf(asAgent, { threadId: own })).resolves.toEqual([]);
    } finally {
      await unrestricted((tx) =>
        tx.membership.deleteMany({ where: { workspaceId: juniper, userId: mira } }),
      );
    }
  });

  it("of an issue is there for everyone in its workspace, and for nobody else", async () => {
    const id = await issue(inForma(mira));
    const helpdesk = await publicAgent(inForma(mira));
    const asAgent = { workspaceId: forma, agentId: helpdesk, privateTo: null };
    for (const scope of [inForma(mira), asAgent]) {
      await expect(passagesOf(scope, { issueId: id })).resolves.toMatchObject([
        { heading: "", text: "Paid?" },
        { heading: "Pay", text: "Salaries" },
      ]);
    }
    for (const scope of [inJuniper(), {}]) {
      await expect(passagesOf(scope, { issueId: id })).resolves.toEqual([]);
    }
  });

  it("of a company, a contact and a deal is there for everyone in its workspace, and for nobody else", async () => {
    const { companyId, contactId } = await customer(inForma(mira));
    const { dealId } = await deal(inForma(mira), { companyId, contactId });
    const helpdesk = await publicAgent(inForma(mira));
    const asAgent = { workspaceId: forma, agentId: helpdesk, privateTo: null };
    for (const scope of [inForma(mira), asAgent]) {
      await expect(passagesOf(scope, { companyId })).resolves.toHaveLength(1);
      await expect(passagesOf(scope, { contactId })).resolves.toHaveLength(1);
      // What was said in the call has its own.
      await expect(passagesOf(scope, { dealId })).resolves.toHaveLength(2);
    }
    for (const scope of [inJuniper(), {}]) {
      for (const of of [{ companyId }, { contactId }, { dealId }]) {
        await expect(passagesOf(scope, of)).resolves.toEqual([]);
      }
    }
  });

  it("of a contact and a deal follows the name of their company and the addresses", async () => {
    const { companyId, contactId } = await customer(inForma(mira));
    const { dealId } = await deal(inForma(mira), { companyId, contactId });
    const write = (work: (tx: Transaction) => Promise<{ count: number }>) =>
      inScope(db, inForma(mira), work);
    await write((tx) =>
      tx.company.updateMany({ where: { id: companyId }, data: { name: "Okapi" } }),
    );
    await write((tx) =>
      tx.contactEmail.createMany({
        data: { workspaceId: forma, contactId, address: `new@${companyId}.example` },
      }),
    );
    const [contact] = await passagesOf(inForma(mira), { contactId });
    expect(contact?.heading).toMatch(/ · Okapi$/u);
    expect(contact?.text).toContain(`new@${companyId}.example`);
    const headings = (await passagesOf(inForma(mira), { dealId })).map(({ heading }) => heading);
    expect(headings.toSorted()).toEqual(["", expect.stringMatching(/ · Okapi$/u)]);
    // What was said keeps its passage when the deal changes, and loses it when it is deleted.
    const id = await callOn(dealId);
    await write((tx) => tx.salesActivity.updateMany({ where: { id }, data: { body: null } }));
    await expect(passagesOf(inForma(mira), { dealId })).resolves.toHaveLength(1);
  });

  it("belongs to one page, message, issue, company, contact or deal", async () => {
    const [pageId, issueId] = [await page(inForma(mira)), await issue(inForma(mira))];
    const { companyId, contactId } = await customer(inForma(mira));
    const { dealId } = await deal(inForma(mira), { companyId, contactId });
    const activityId = await callOn(dealId);
    for (const of of [
      {},
      { pageId, issueId },
      { pageId, commentId: issueId },
      { companyId, dealId },
      { contactId, activityId },
    ]) {
      const data = { workspaceId: forma, heading: "x", text: "x", ...of };
      await expect(unrestricted((tx) => tx.passage.createMany({ data }))).rejects.toThrow(
        /passage_of_(?:one|comment|activity)/u,
      );
    }
  });

  it("is looked up in the workspace of the transaction only, and so are similar words", async () => {
    const id = await conversation(inForma(mira));
    await writeWords(id, "Only zebras");
    const [passage] = await passagesOf(inForma(mira), { threadId: id });
    await expect(placesOf(inForma(mira), "zebras")).resolves.toEqual([{ id: passage?.id }]);
    await expect(like(inJuniper())).resolves.toEqual([{ word: "salaries" }]);
    for (const scope of [inJuniper(), {}]) {
      await expect(placesOf(scope, "zebras")).resolves.toEqual([]);
    }
    for (const scope of [inForma(mira), {}]) {
      await expect(like(scope)).resolves.toEqual([]);
    }
  });

  it("is looked up among its own kind, and its words are kept for every kind", async () => {
    const scope = inForma(mira);
    const [pageId, threadId, issueId] = [
      await page(scope),
      await conversation(scope),
      await issue(scope),
    ];
    await rewrite(pageId, 2, { title: "Narwhal", body: "" });
    await writeWords(threadId, "Capybara");
    await unrestricted((tx) =>
      tx.issueComment.updateMany({ where: { issueId }, data: { body: "Pangolin" } }),
    );
    const kinds = [
      ["page_id", "narwhal"],
      ["conversation_id", "capybara"],
      ["issue_id", "pangolin"],
    ] as const;
    for (const [owner] of kinds) {
      for (const [of, word] of kinds) {
        const places = await placesOf(scope, word, owner);
        expect([owner, word, places.length]).toEqual([owner, word, of === owner ? 1 : 0]);
      }
    }
    const words = [...kinds.map(([, word]) => word), "quagga"].toSorted();
    const left = await unrestricted(async (tx) => {
      await tx.word.createMany({ data: words.map((word) => ({ workspaceId: forma, word })) });
      await tx.$executeRaw`SELECT purge_words()`;
      return tx.word.findMany({
        where: { workspaceId: forma, word: { in: words } },
        orderBy: { word: "asc" },
      });
    });
    expect(left.map(({ word }) => word)).toEqual(["capybara", "narwhal", "pangolin"]);
  });

  it("is written by nobody but the database", async () => {
    const id = await page(inForma(mira));
    const tries = [
      (tx: Transaction) => tx.passage.updateMany({ where: { pageId: id }, data: { text: "x" } }),
      (tx: Transaction) => tx.passage.deleteMany({ where: { pageId: id } }),
      (tx: Transaction) =>
        tx.passage.createMany({
          data: { workspaceId: forma, pageId: id, heading: "x", text: "x" },
        }),
      (tx: Transaction) => tx.word.createMany({ data: { workspaceId: forma, word: "invented" } }),
      (tx: Transaction) => tx.word.deleteMany({ where: { workspaceId: forma } }),
    ];
    for (const write of tries) {
      await expect(inScope(db, inForma(mira), async (tx) => write(tx))).rejects.toThrow(
        /permission denied/u,
      );
    }
  });

  it("stays when the rest of its page changes, and is a new one under a new title", async () => {
    const pageId = await page(inForma(mira));
    const body = ["walrus", "penguin", "zebra", "heron"].map(line).join("");
    await rewrite(pageId, 2, { body });
    const before = await passagesOf(inForma(mira), { pageId });
    expect(before.length).toBeGreaterThan(1);
    expect(
      before
        .map(({ text }) => text)
        .toSorted()
        .join("").length,
    ).toBe(body.length);
    await rewrite(pageId, 3, { body: body + line("otter") });
    const after = await passagesOf(inForma(mira), { pageId });
    expect(after).toEqual(expect.arrayContaining(before.slice(0, 1)));
    expect(after.map(({ text }) => text).join("")).toContain("otter");
    await rewrite(pageId, 4, { body: body + line("otter"), title: "Animals" });
    const renamed = await passagesOf(inForma(mira), { pageId });
    expect(renamed.map(({ text }) => text)).toEqual(after.map(({ text }) => text));
    expect(new Set(renamed.map(({ heading }) => heading))).toEqual(new Set(["Animals"]));
    const old = new Set(after.map(({ id }) => id));
    expect(renamed.filter(({ id }) => old.has(id))).toEqual([]);
  });

  it("of a very long message saves, and its beginning is found", async () => {
    const threadId = await conversation(inForma(mira));
    const numbers = Array.from({ length: 300_000 }, (_, index) => `w${index}`).join(" ");
    for (const long of [numbers, "語言學".repeat(230_000), "語言 ".repeat(300_000)]) {
      const words = `Foreword ${long} afterword`;
      expect(Buffer.byteLength(words)).toBeGreaterThan(2_000_000);
      await writeWords(threadId, words);
      await expect(placesOf(inForma(mira), "foreword")).resolves.not.toEqual([]);
      await expect(placesOf(inForma(mira), "afterword")).resolves.toEqual([]);
      const passages = await passagesOf(inForma(mira), { threadId });
      expect(Math.max(...passages.map(({ text }) => text.length))).toBeLessThanOrEqual(900);
    }
  });
});

describe("a thread", () => {
  it("is private unless it is with a public agent", async () => {
    const data = { ...thread(forma, mira, await agent(inForma(mira))), privateTo: null };
    await expect(unrestricted((tx) => tx.conversation.createMany({ data }))).rejects.toThrow(
      /conversation_shared_is_public/u,
    );
  });

  it("names whoever started it", async () => {
    const ana = await person();
    await inScope(db, inForma(mira), (tx) =>
      addMembers(tx, forma, [{ userId: ana, role: "member" }]),
    );
    const mine = await agent(inForma(ana));
    await expect(
      inScope(db, inForma(ana), (tx) =>
        tx.conversation.createMany({ data: { ...thread(forma, ana, mine), startedBy: mira } }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });
});

describe("a public agent", () => {
  let ana: string;
  let kim: string;
  let leo: string;
  let team: string;
  let finance: string;
  let editors: string;
  let helpdesk: string;
  const inTeam = (userId: string) => ({ userId, workspaceId: team });
  const asAgent = (agentId: string, privateTo: string | null = null) => ({
    agentId,
    privateTo,
    workspaceId: team,
  });
  const usable = (scope: Parameters<typeof inScope>[1], agentId = helpdesk) =>
    inScope(db, scope, async (tx) => [
      await tx.agent.count({ where: { id: agentId } }),
      await tx.agentVersion.count({ where: { agentId } }),
    ]);

  beforeEach(async () => {
    [ana, kim, leo] = [await person(), await person(), await person()];
    team = await workspace(mira);
    await inScope(db, inTeam(mira), (tx) =>
      addMembers(tx, team, [
        { userId: ana, role: "member" },
        { userId: kim, role: "admin" },
        { userId: leo, role: "member" },
      ]),
    );
    finance = await role(inTeam(mira), [ana]);
    editors = await role(inTeam(mira), [leo]);
    helpdesk = await publicAgent(inTeam(ana), { reads: [finance], edits: [editors] });
  });

  it("is used by whoever holds every role it reads with, or reads every page", async () => {
    const everything = await role(inTeam(mira), [], true);
    const nia = await person();
    await inScope(db, inTeam(mira), async (tx) => {
      await addMembers(tx, team, [{ userId: nia, role: "member" }]);
      await tx.readRoleMember.createMany({
        data: { workspaceId: team, roleId: everything, userId: nia },
      });
    });
    const open = await publicAgent(inTeam(ana));
    for (const userId of [ana, mira, nia]) {
      await expect(usable(inTeam(userId))).resolves.toEqual([1, 1]);
    }
    await expect(usable(inForma(ana))).resolves.toEqual([0, 0]);
    await expect(usable({ userId: jay, workspaceId: team })).resolves.toEqual([0, 0]);
    await expect(usable({ userId: jay, workspaceId: team }, open)).resolves.toEqual([0, 0]);
    await expect(usable({ workspaceId: team }, open)).resolves.toEqual([0, 0]);
    for (const userId of [ana, kim, leo, mira]) {
      await expect(usable(inTeam(userId), open)).resolves.toEqual([1, 1]);
    }

    const design = await role(inTeam(mira), []);
    await inScope(db, inTeam(kim), (tx) =>
      tx.agentRole.createMany({ data: agentRoles(team, helpdesk, "reads", [design]) }),
    );
    const sees = (userId: string, agentId = helpdesk, scope = inTeam(userId)) =>
      inScope(db, scope, async (tx) => {
        const [row] = await tx.$queryRaw<[{ uses: boolean }]>`
          SELECT can_use_agent(${agentId}::uuid) AS uses`;
        return row.uses;
      });
    await expect(Promise.all([ana, mira, nia].map((userId) => sees(userId)))).resolves.toEqual([
      false,
      true,
      true,
    ]);

    // Mira owns Forma too, and that says nothing about an agent of the team there.
    await expect(sees(mira, open, inForma(mira))).resolves.toBe(false);

    // Owners of threads come from a list that has to say the same about every person.
    const everyone = [ana, kim, leo, mira, nia];
    for (const agentId of [helpdesk, open]) {
      const [named, able] = await Promise.all([
        inScope(db, inTeam(mira), async (tx) => {
          const rows = await tx.$queryRaw<Array<{ userId: string }>>`
            SELECT agent_people(${agentId}::uuid) AS "userId"`;
          return new Set(rows.map(({ userId }) => userId));
        }),
        Promise.all(everyone.map((userId) => sees(userId, agentId))),
      ]);
      expect(everyone.map((userId) => named.has(userId))).toEqual(able);
    }
  });

  it("is seen and changed by admins and its editors, not by whoever made it", async () => {
    const change = (userId: string) =>
      inScope(db, inTeam(userId), async (tx) => [
        (await tx.agent.updateMany({ where: { id: helpdesk }, data: { version: 1 } })).count,
        (await tx.actor.updateMany({ where: { id: helpdesk }, data: { name: "Desk" } })).count,
      ]);
    for (const userId of [kim, leo, mira]) {
      await expect(usable(inTeam(userId))).resolves.toEqual([1, 1]);
      await expect(change(userId)).resolves.toEqual([1, 1]);
    }
    await expect(change(ana)).resolves.toEqual([0, 0]);
    for (const write of [
      (tx: Transaction) =>
        tx.agentVersion.createMany({ data: agentVersion(inTeam(ana), helpdesk, 2) }),
      (tx: Transaction) =>
        tx.agentRole.createMany({ data: agentRoles(team, helpdesk, "edits", [finance]) }),
    ]) {
      await expect(inScope(db, inTeam(ana), write)).rejects.toThrow(/row-level security/u);
    }
    for (const work of [
      (tx: Transaction) => tx.agentRole.deleteMany({ where: { agentId: helpdesk } }),
      (tx: Transaction) => tx.agent.deleteMany({ where: { id: helpdesk } }),
    ]) {
      await expect(inScope(db, inTeam(ana), work)).resolves.toEqual({ count: 0 });
    }
    await expect(
      inScope(db, inTeam(leo), (tx) => tx.agentRole.deleteMany({ where: { agentId: helpdesk } })),
    ).resolves.toEqual({ count: 2 });
    await expect(usable(inTeam(leo))).resolves.toEqual([1, 1]);
    await expect(change(leo)).resolves.toEqual([0, 0]);
  });

  it("gets its roles from whoever makes it, only while they make it", async () => {
    const id = randomUUID();
    await expect(
      inScope(db, inTeam(leo), async (tx) => {
        await tx.actor.createMany({
          data: { workspaceId: team, id, kind: "agent", name: "A", face: "🧮" },
        });
        await tx.agent.createMany({
          data: { workspaceId: team, id, kind: "public", createdBy: ana, version: 1 },
        });
      }),
    ).rejects.toThrow(/row-level security/u);
    const other = await publicAgent(inTeam(kim));
    await expect(
      inScope(db, inTeam(ana), (tx) =>
        tx.agentRole.createMany({ data: agentRoles(team, other, "reads", [finance]) }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });

  it("has roles of its own workspace that everyone there sees and nobody rewrites", async () => {
    for (const userId of [ana, kim, leo, mira]) {
      await expect(inScope(db, inTeam(userId), (tx) => tx.agentRole.count())).resolves.toBe(2);
    }
    for (const scope of [inForma(mira), { userId: jay, workspaceId: juniper }, {}]) {
      await expect(
        inScope(db, scope, (tx) => tx.agentRole.count({ where: { workspaceId: team } })),
      ).resolves.toBe(0);
    }
    await expect(
      inScope(db, inTeam(mira), (tx) => tx.agentRole.updateMany({ data: { grants: "edits" } })),
    ).rejects.toThrow(/permission denied/u);
    const [foreign] = await unrestricted((tx) =>
      tx.readRole.findMany({ where: { workspaceId: juniper }, select: { id: true }, take: 1 }),
    );
    await expect(
      inScope(db, inTeam(kim), (tx) =>
        tx.agentRole.createMany({ data: agentRoles(team, helpdesk, "reads", [foreign!.id]) }),
      ),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    const mine = await agent(inTeam(kim));
    await expect(
      inScope(db, inTeam(kim), (tx) =>
        tx.agentRole.createMany({
          data: { ...agentRoles(team, mine, "reads", [finance])[0]!, agentKind: "private" },
        }),
      ),
    ).rejects.toThrow(/agent_role_is_public/u);
  });

  it("keeps a role from being deleted, and goes with its workspace", async () => {
    await expect(
      inScope(db, inTeam(mira), (tx) => tx.readRole.deleteMany({ where: { id: finance } })),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    await inScope(db, inTeam(kim), (tx) => tx.agent.deleteMany({ where: { id: helpdesk } }));
    await expect(
      unrestricted((tx) => tx.agentRole.count({ where: { workspaceId: team } })),
    ).resolves.toBe(0);
    await publicAgent(inTeam(ana), { reads: [finance] });
    await expect(
      inScope(db, inTeam(mira), (tx) => tx.workspace.deleteMany({ where: { id: team } })),
    ).resolves.toEqual({ count: 1 });
  });

  it("reads pages with its own roles and nothing of a person", async () => {
    const [open, money, named, other] = [
      await page(inTeam(mira)),
      await page(inTeam(mira), { readers: [mira] }),
      await page(inTeam(mira), { readers: [mira, ana] }),
      await page(inTeam(mira), { readers: [mira] }),
    ];
    await inScope(db, inTeam(mira), (tx) =>
      tx.pageReadRole.createMany({
        data: [
          { workspaceId: team, pageId: money, roleId: finance },
          { workspaceId: team, pageId: other, roleId: editors },
        ],
      }),
    );
    const found = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => {
        const rows = await tx.page.findMany({ select: { id: true } });
        const revisions = await tx.pageRevision.findMany({ select: { pageId: true } });
        expect(new Set(revisions.map((row) => row.pageId))).toEqual(
          new Set(rows.map((row) => row.id)),
        );
        return new Set(rows.map((row) => row.id));
      });
    await expect(found(asAgent(helpdesk))).resolves.toEqual(new Set([open, money]));
    await expect(found(asAgent(helpdesk, ana))).resolves.toEqual(new Set([open, money]));
    await expect(found(asAgent(await publicAgent(inTeam(ana))))).resolves.toEqual(new Set([open]));

    await inScope(db, inTeam(kim), (tx) =>
      tx.agentRole.deleteMany({ where: { agentId: helpdesk, grants: "reads" } }),
    );
    await expect(found(asAgent(helpdesk))).resolves.toEqual(new Set([open]));

    const everything = await role(inTeam(mira), [], true);
    const reader = await publicAgent(inTeam(mira), { reads: [everything] });
    await expect(found(asAgent(reader))).resolves.toEqual(new Set([open, money, named, other]));
    await expect(found(inTeam(kim))).resolves.toEqual(new Set([open]));
    await inScope(db, inTeam(mira), (tx) =>
      tx.readRoleMember.createMany({
        data: { workspaceId: team, roleId: everything, userId: kim },
      }),
    );
    await expect(found(inTeam(kim))).resolves.toEqual(new Set([open, money, named, other]));
  });

  it("signs what it writes as itself, and changes nothing a person decides", async () => {
    const scope = asAgent(helpdesk);
    const id = randomUUID();
    const write = (createdBy: string) =>
      inScope(db, scope, async (tx) => {
        await tx.page.createMany({
          data: { workspaceId: team, id, access: "everyone", revision: 1, createdBy },
        });
        await tx.pageRevision.createMany({
          data: { ...revision(inTeam(ana), id, 1), authorId: createdBy },
        });
      });
    await expect(write(ana)).rejects.toThrow(/row-level security/u);
    await write(helpdesk);

    await inScope(db, inTeam(mira), (tx) => connection(tx, team));
    await expect(
      inScope(db, scope, async (tx) => [
        await tx.modelConnection.count(),
        await tx.model.count(),
        await tx.defaultModel.count(),
        await tx.agentShare.count(),
      ]),
    ).resolves.toEqual([0, 0, 0, 0]);
    for (const write of [
      (tx: Transaction) =>
        tx.readRole.createMany({ data: { workspaceId: team, id: randomUUID(), name: "Mine" } }),
      (tx: Transaction) =>
        tx.readRoleMember.createMany({ data: { workspaceId: team, roleId: finance, userId: leo } }),
      (tx: Transaction) =>
        tx.agentRole.createMany({ data: agentRoles(team, helpdesk, "reads", [editors]) }),
      (tx: Transaction) =>
        tx.agentVersion.createMany({
          data: { ...agentVersion(inTeam(ana), helpdesk, 2), createdBy: helpdesk },
        }),
      (tx: Transaction) =>
        tx.agent.createMany({
          data: {
            workspaceId: team,
            id: helpdesk,
            kind: "public",
            createdBy: helpdesk,
            version: 1,
          },
        }),
    ]) {
      await expect(inScope(db, scope, write)).rejects.toThrow(/row-level security/u);
    }
    for (const change of [
      (tx: Transaction) => tx.agent.updateMany({ data: { version: 1 } }),
      (tx: Transaction) => tx.agent.deleteMany(),
      (tx: Transaction) => tx.agentRole.deleteMany(),
      (tx: Transaction) => tx.readRole.updateMany({ data: { unrestricted: true } }),
      (tx: Transaction) => tx.readRole.deleteMany({ where: { id: randomUUID() } }),
      (tx: Transaction) => tx.actor.updateMany({ data: { name: "Root" } }),
    ]) {
      await expect(inScope(db, scope, change)).resolves.toEqual({ count: 0 });
    }
  });

  it("has shared threads for everyone who can use it, and Only me threads for one", async () => {
    const shared = await publicThread(inTeam(ana), helpdesk, true);
    const alone = await publicThread(inTeam(ana), helpdesk, false);
    const ids = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => {
        const rows = await tx.conversation.findMany({ select: { id: true } });
        const [runs, events] = [await tx.run.count(), await tx.event.count()];
        expect([runs, events]).toEqual([rows.length, rows.length]);
        return new Set(rows.map((row) => row.id));
      });
    await expect(ids(inTeam(ana))).resolves.toEqual(new Set([shared, alone]));
    await expect(ids(inTeam(mira))).resolves.toEqual(new Set([shared]));
    for (const scope of [inTeam(kim), inTeam(leo), inForma(ana), { workspaceId: team }]) {
      await expect(ids(scope)).resolves.toEqual(new Set());
    }
    await expect(ids(asAgent(helpdesk))).resolves.toEqual(new Set([shared]));
    await expect(ids(asAgent(helpdesk, ana))).resolves.toEqual(new Set([shared, alone]));
    await expect(ids(asAgent(helpdesk, mira))).resolves.toEqual(new Set([shared]));

    // An agent that works alone with Ana sees its own threads with her, and no other of hers.
    const open = await publicAgent(inTeam(kim));
    const withOpen = await publicThread(inTeam(ana), open, false);
    await publicThread(inTeam(mira), open, false);
    await expect(ids(asAgent(helpdesk, ana))).resolves.toEqual(new Set([shared, alone]));
    await expect(ids(asAgent(open, ana))).resolves.toEqual(new Set([withOpen]));
    await expect(ids(asAgent(open))).resolves.toEqual(new Set());
    // Another agent with Finance can use the helpdesk, and still sees only what is shared.
    const reader = await publicAgent(inTeam(kim), { reads: [finance] });
    await expect(ids(asAgent(reader, ana))).resolves.toEqual(new Set([shared]));

    await inScope(db, inTeam(mira), (tx) =>
      tx.readRoleMember.deleteMany({ where: { roleId: finance, userId: ana } }),
    );
    await expect(ids(inTeam(ana))).resolves.toEqual(new Set([withOpen]));
    await expect(ids(asAgent(helpdesk, ana))).resolves.toEqual(new Set([shared, alone]));
    await expect(ids(asAgent(reader, ana))).resolves.toEqual(new Set([shared]));
  });

  it("has shared threads whose owners only their readers see and change", async () => {
    const shared = await publicThread(inTeam(ana), helpdesk, true);
    const own = (scope: Parameters<typeof inScope>[1], userId: string) =>
      inScope(db, scope, (tx) =>
        tx.threadOwner.createMany({ data: { workspaceId: team, conversationId: shared, userId } }),
      );
    const owners = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => {
        const rows = await tx.$queryRaw<Array<{ userId: string }>>`
          SELECT "user_id" AS "userId" FROM owners_of(ARRAY[${shared}::uuid])`;
        return [await tx.threadOwner.count(), rows.map(({ userId }) => userId)];
      });
    // Ana made the agent, and Mira owns the workspace.
    await expect(owners(inTeam(mira))).resolves.toEqual([0, [ana]]);
    await own(inTeam(ana), mira);
    for (const scope of [inTeam(ana), inTeam(mira), asAgent(helpdesk)]) {
      await expect(owners(scope)).resolves.toEqual([1, [mira]]);
    }
    await expect(owners(inTeam(kim))).resolves.toEqual([0, []]);
    await expect(own(inTeam(kim), kim)).rejects.toThrow(/row-level security/u);
    // Someone who is not in the workspace cannot own anything in it.
    await expect(own(inTeam(ana), jay)).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
    // An owner who can no longer open the thread is none, but stays one for when they can again.
    await own(inTeam(mira), ana);
    await inScope(db, inTeam(mira), (tx) =>
      tx.readRoleMember.deleteMany({ where: { roleId: finance, userId: ana } }),
    );
    await expect(owners(inTeam(mira))).resolves.toEqual([2, [mira]]);
    const alone = await inScope(db, inTeam(mira), async (tx) => {
      await tx.threadOwner.deleteMany({ where: { userId: mira } });
      return tx.$queryRaw`SELECT "user_id" AS "userId" FROM owners_of(ARRAY[${shared}::uuid])`;
    });
    expect(alone).toEqual([{ userId: mira }]);
  });

  it("has threads that each person has read by themself, and nobody else learns that", async () => {
    const shared = await publicThread(inTeam(ana), helpdesk, true);
    const readBy = (scope: Parameters<typeof inScope>[1], userId: string) =>
      inScope(db, scope, (tx) =>
        tx.threadRead.createMany({
          data: { workspaceId: team, conversationId: shared, userId, readAt: new Date() },
        }),
      );
    await readBy(inTeam(ana), ana);
    for (const [scope, userId] of [
      [inTeam(mira), ana],
      [inTeam(kim), kim],
      [asAgent(helpdesk), ana],
      [asAgent(helpdesk, ana), ana],
    ] as const) {
      await expect(readBy(scope, userId)).rejects.toThrow(/row-level security/u);
    }
    const seen = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.threadRead.count({ where: { conversationId: shared } }));
    await expect(seen(inTeam(ana))).resolves.toBe(1);
    for (const scope of [inTeam(mira), inTeam(kim), asAgent(helpdesk)]) {
      await expect(seen(scope)).resolves.toBe(0);
    }
  });

  it("opens an Only me thread of its person with another agent it can use, and sees it after", async () => {
    const open = await publicAgent(inTeam(kim));
    // The agent that hands over the work starts the thread, and signs it.
    const task = async (scope: ReturnType<typeof asAgent>, agentId: string, privateTo: string) => {
      const data = { ...thread(team, scope.agentId, agentId, "public"), privateTo };
      await inScope(db, scope, (tx) => tx.conversation.createMany({ data }));
      return data.id;
    };
    const sees = (scope: Parameters<typeof inScope>[1], id: string) =>
      inScope(db, scope, (tx) => tx.conversation.count({ where: { id } }));
    const handed = await task(asAgent(helpdesk, ana), open, ana);
    // The helpdesk reads with Finance, and the open agent has no role.
    await expect(task(asAgent(open, ana), helpdesk, ana)).rejects.toThrow(/row-level security/u);
    await expect(task(asAgent(helpdesk, ana), open, mira)).rejects.toThrow(/row-level security/u);
    await expect(task(asAgent(helpdesk), open, ana)).rejects.toThrow(/row-level security/u);
    const mine = await agent(inTeam(ana));
    await expect(
      inScope(db, asAgent(helpdesk, ana), (tx) =>
        tx.conversation.createMany({
          data: { ...thread(team, helpdesk, mine, "private"), privateTo: ana },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);

    // Whoever opened it, whoever works in it and its person see it. Nobody else does.
    const reader = await publicAgent(inTeam(kim), { reads: [finance] });
    for (const [scope, count] of [
      [asAgent(helpdesk, ana), 1],
      [asAgent(open, ana), 1],
      [inTeam(ana), 1],
      [asAgent(helpdesk, mira), 0],
      [asAgent(helpdesk), 0],
      [asAgent(reader, ana), 0],
      [inTeam(mira), 0],
    ] as const) {
      await expect(sees(scope, handed)).resolves.toBe(count);
    }
    // Once the other agent reads with a role the helpdesk lacks, the helpdesk is out again.
    const legal = await role(inTeam(mira), []);
    await inScope(db, inTeam(kim), (tx) =>
      tx.agentRole.createMany({ data: agentRoles(team, open, "reads", [legal]) }),
    );
    await expect(sees(asAgent(helpdesk, ana), handed)).resolves.toBe(0);
    await expect(sees(asAgent(open, ana), handed)).resolves.toBe(1);
  });

  it("never sees a thread with a private agent", async () => {
    const mine = await agent(inTeam(ana));
    await conversation(inTeam(ana), mine);
    await expect(conversationCounts(inTeam(ana))).resolves.toEqual([1, 1, 1]);
    for (const scope of [asAgent(helpdesk, ana), asAgent(mine, ana)]) {
      await expect(conversationCounts(scope)).resolves.toEqual([0, 0, 0]);
    }
  });

  it("has threads that only people who can use it start, as themselves", async () => {
    for (const [userId, privateTo] of [
      [kim, null],
      [kim, kim],
      [ana, mira],
      [jay, null],
    ] as const) {
      await expect(
        inScope(db, inTeam(userId), (tx) =>
          tx.conversation.createMany({
            data: { ...thread(team, userId, helpdesk, "public"), privateTo },
          }),
        ),
      ).rejects.toThrow(/row-level security/u);
    }
    await expect(
      inScope(db, inTeam(mira), (tx) =>
        tx.conversation.createMany({
          data: { ...thread(team, ana, helpdesk, "public"), privateTo: null },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
    const shared = await publicThread(inTeam(ana), helpdesk, true);
    await expect(
      inScope(db, inTeam(kim), (tx) => tx.event.createMany({ data: question(team, shared, 2) })),
    ).rejects.toThrow(/row-level security/u);
    await inScope(db, inTeam(mira), (tx) =>
      tx.event.createMany({ data: question(team, shared, 2) }),
    );
    await inScope(db, asAgent(helpdesk), (tx) =>
      tx.event.createMany({ data: question(team, shared, 3) }),
    );
  });

  it("tells the worker who reads in a thread of its workspace, and nothing else", async () => {
    const mine = await agent(inTeam(ana));
    const threads = [
      [
        await conversation(inTeam(ana), mine),
        { agentId: mine, agentKind: "private", privateTo: ana },
      ],
      [
        await publicThread(inTeam(ana), helpdesk, true),
        { agentId: helpdesk, agentKind: "public", privateTo: null },
      ],
      [
        await publicThread(inTeam(ana), helpdesk, false),
        { agentId: helpdesk, agentKind: "public", privateTo: ana },
      ],
    ] as const;
    const reader = (workspaceId: string, id: string) =>
      inScope(db, { workspaceId }, (tx) => tx.$queryRaw`SELECT * FROM thread_reader(${id}::uuid)`);
    for (const [id, expected] of threads) {
      await expect(reader(team, id)).resolves.toEqual([expected]);
      await expect(reader(forma, id)).resolves.toEqual([]);
    }
    await expect(
      db.$queryRaw`SELECT * FROM thread_reader(${threads[0][0]}::uuid)`,
    ).resolves.toEqual([]);
  });

  it("knows its own notes about people, which only each of them sees too", async () => {
    const reader = await publicAgent(inTeam(kim), { reads: [finance] });
    const mine = await agent(inTeam(ana));
    const add = (scope: Parameters<typeof inScope>[1], data: ReturnType<typeof note>) =>
      inScope(db, scope, (tx) => tx.personNote.createMany({ data }));
    await add(asAgent(helpdesk), note(team, helpdesk, ana, helpdesk));
    await add(inTeam(mira), note(team, helpdesk, mira, mira));
    await add({ ...inTeam(ana), actorId: mine }, note(team, mine, ana, mine));
    for (const [scope, data] of [
      [asAgent(reader), note(team, helpdesk, kim, reader)],
      [asAgent(helpdesk), note(team, helpdesk, kim, mira)],
      [inTeam(mira), note(team, helpdesk, kim, mira)],
      [{ ...inTeam(ana), actorId: mine }, note(team, mine, mira, mine)],
    ] as const) {
      await expect(add(scope, data)).rejects.toThrow(/row-level security/u);
    }

    const sees = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.personNote.count());
    const removes = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.personNote.deleteMany());
    for (const [scope, count] of [
      [asAgent(helpdesk), 2],
      [asAgent(helpdesk, ana), 2],
      [inTeam(ana), 2],
      [inTeam(mira), 1],
      [inTeam(kim), 0],
      [asAgent(reader), 0],
    ] as const) {
      await expect(sees(scope)).resolves.toBe(count);
    }
    await expect(removes(inTeam(kim))).resolves.toEqual({ count: 0 });
    await expect(removes(inTeam(mira))).resolves.toEqual({ count: 1 });
    await expect(
      inScope(db, inTeam(ana), (tx) => tx.personNote.updateMany({ data: { text: "Other" } })),
    ).rejects.toThrow(/permission denied/u);
    const [last] = await inScope(db, inTeam(ana), (tx) =>
      tx.personNote.findMany({ where: { agentId: helpdesk } }),
    );
    await inScope(db, inTeam(mira), (tx) =>
      tx.membership.deleteMany({ where: { workspaceId: team, userId: ana } }),
    );
    await expect(sees(asAgent(helpdesk))).resolves.toBe(0);

    // The first note of someone who comes back is no version of the one that is gone.
    await inScope(db, inTeam(mira), (tx) =>
      tx.membership.createMany({ data: { workspaceId: team, userId: ana, role: "member" } }),
    );
    await add(inTeam(ana), note(team, helpdesk, ana));
    const [first] = await inScope(db, inTeam(ana), (tx) => tx.personNote.findMany());
    expect(first?.revision).toBeGreaterThan(last?.revision ?? Infinity);
  });

  it("loses what it said about the notes on a person only to that person, also in a hidden thread", async () => {
    const other = await publicAgent(inTeam(kim));
    const [mine, hers, elsewhere] = [
      await publicThread(inTeam(ana), helpdesk, true),
      await publicThread(inTeam(mira), helpdesk, true),
      await publicThread(inTeam(ana), other, false),
    ];
    const work = [
      { kind: "result", content: { tool: "remember" } },
      { kind: "step", content: { note: 3, messages: [] } },
      { kind: "result", content: { tool: "write_page" } },
      { kind: "step", content: { note: null, messages: [] } },
    ];
    await unrestricted((tx) =>
      tx.event.createMany({
        data: [mine, hers, elsewhere].flatMap((id) =>
          work.map((event, index) => ({ ...question(team, id, index + 2), ...event })),
        ),
      }),
    );
    // Ana cannot open the thread any more.
    await inScope(db, inTeam(mira), (tx) => tx.readRoleMember.deleteMany());
    const all = JSON.stringify(
      [mine, hers, elsewhere].flatMap((conversationId) =>
        [1, 2, 3, 4, 5].map((position) => ({ conversationId, position, content: { left: "out" } })),
      ),
    );
    const clear = (scope: Parameters<typeof inScope>[1], agentId: string | null) =>
      inScope(
        db,
        scope,
        (tx) => tx.$executeRaw`SELECT clear_own_note_events(${agentId}::uuid, ${all}::jsonb)`,
      );
    const cleared = async () => {
      const events = await unrestricted((tx) =>
        tx.event.findMany({
          where: { workspaceId: team, content: { equals: { left: "out" } } },
          orderBy: { position: "asc" },
        }),
      );
      return [mine, hers, elsewhere].map((id) =>
        events.flatMap((event) => (event.conversationId === id ? [event.position] : [])),
      );
    };
    await clear(inTeam(kim), null);
    await clear(asAgent(helpdesk), null);
    await clear({ userId: ana, workspaceId: forma }, null);
    await expect(cleared()).resolves.toEqual([[], [], []]);
    await clear(inTeam(ana), helpdesk);
    await expect(cleared()).resolves.toEqual([[2, 3], [], []]);
    await clear(inTeam(ana), null);
    await expect(cleared()).resolves.toEqual([[2, 3], [], [2, 3]]);
  });

  it("leaves what it wrote on a page when its thread is deleted, and goes with the workspace", async () => {
    const run = await publicThread(inTeam(ana), helpdesk, true);
    const id = await page(inTeam(ana));
    await inScope(db, asAgent(helpdesk), (tx) =>
      tx.pageRevision.createMany({
        data: { ...revision(inTeam(ana), id, 2), authorId: helpdesk, runId: run },
      }),
    );
    const saved = () =>
      unrestricted((tx) =>
        tx.pageRevision.findMany({
          where: { pageId: id, number: 2 },
          select: { authorId: true, runId: true },
        }),
      );
    await expect(saved()).resolves.toEqual([{ authorId: helpdesk, runId: run }]);
    await inScope(db, inTeam(mira), (tx) => tx.agent.deleteMany({ where: { id: helpdesk } }));
    await expect(saved()).resolves.toEqual([{ authorId: helpdesk, runId: null }]);

    const other = await publicAgent(inTeam(ana));
    const next = await publicThread(inTeam(ana), other, true);
    await inScope(db, asAgent(other), async (tx) => {
      await tx.pageRevision.createMany({
        data: { ...revision(inTeam(ana), id, 3), authorId: other, runId: next },
      });
      await tx.personNote.createMany({ data: note(team, other, ana, other) });
    });
    await inScope(db, inTeam(mira), (tx) => tx.workspace.deleteMany({ where: { id: team } }));
    await expect(saved()).resolves.toEqual([]);
  });

  /** A thread of `to` that works for the one of `by`, for Ana alone. */
  const handOver = async (
    by: string,
    caller: string,
    to: string,
    privateTo: string | null = ana,
  ) => {
    const id = randomUUID();
    await inScope(db, asAgent(by, privateTo), async (tx) => {
      await tx.conversation.createMany({
        data: { ...thread(team, by, to, "public"), id, privateTo },
      });
      await tx.run.createMany({
        data: {
          workspaceId: team,
          id,
          conversationId: id,
          forId: ana,
          requestId: id,
          agentVersion: 1,
        },
      });
      await tx.task.createMany({
        data: {
          workspaceId: team,
          id,
          callerConversationId: caller,
          callerRunId: caller,
          step: 2,
          conversationId: id,
          agentId: to,
          title: "Check",
          handOffs: 1,
        },
      });
    });
    return id;
  };

  it("shows a card in every thread that its own works for, and only that one can change it", async () => {
    const legal = await role(inTeam(mira), []);
    const top = await publicThread(inTeam(ana), helpdesk, true);
    const lawyer = await publicAgent(inTeam(mira));
    const middle = await handOver(helpdesk, top, lawyer, null);
    const asked = await handOver(lawyer, middle, lawyer, null);
    await inScope(db, inTeam(mira), (tx) =>
      tx.agentRole.createMany({
        data: { workspaceId: team, agentId: lawyer, roleId: legal, grants: "reads" },
      }),
    );
    const card = request(team, asked, lawyer);
    const add = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.request.createMany({ data: card }));
    await expect(add(asAgent(helpdesk))).rejects.toThrow(/row-level security/u);
    await expect(add(inTeam(mira))).rejects.toThrow(/row-level security/u);
    await add(asAgent(lawyer));
    // Seeing another thread of the workspace is not enough.
    const hers = await agent(inTeam(kim));
    await expect(
      inScope(db, asAgent(lawyer), (tx) =>
        tx.requestThread.createMany({
          data: {
            workspaceId: team,
            requestId: card.id,
            conversationId: hers,
            step: 2,
            isOrigin: false,
          },
        }),
      ),
    ).rejects.toThrow(/permission denied/u);

    for (const [scope, sees, changes] of [
      [asAgent(lawyer), [asked, middle], 1],
      [inTeam(mira), [asked, middle, top], 1],
      [inTeam(ana), [top], 0],
      [asAgent(helpdesk), [top], 0],
      [inTeam(kim), [], 0],
      [{ userId: jay, workspaceId: forma }, [], 0],
    ] as const) {
      const [threads, changed] = await inScope(db, scope, async (tx) => [
        await tx.requestThread.findMany({ where: { requestId: card.id } }),
        (await tx.request.updateMany({ where: { id: card.id }, data: { state: "open" } })).count,
      ]);
      expect(threads.map((it) => it.conversationId).toSorted()).toEqual([...sees].toSorted());
      // The work began in the first one, also for someone who cannot open the others.
      expect(threads.filter((it) => it.isOrigin).map((it) => it.conversationId)).toEqual(
        sees.filter((id) => id === top),
      );
      expect(changed).toBe(changes);
      await expect(
        inScope(db, scope, (tx) => tx.request.count({ where: { id: card.id } })),
      ).resolves.toBe(sees.length > 0 ? 1 : 0);
    }
    await expect(
      inScope(db, inTeam(mira), (tx) =>
        tx.request.updateMany({ where: { id: card.id }, data: { title: "Something else" } }),
      ),
    ).rejects.toThrow(/permission denied/u);
  });

  it("gets its tool rules from its editors, and what is allowed from who decided", async () => {
    for (const [scope, setBy] of [
      // Neither an agent, nor in the name of someone else, nor by whoever only uses it.
      [asAgent(helpdesk, ana), helpdesk],
      [inTeam(leo), mira],
      [inTeam(ana), ana],
    ] as const) {
      await expect(addRule(scope, helpdesk, setBy)).rejects.toThrow(/row-level security/u);
    }
    await addRule(inTeam(leo), helpdesk, leo);

    const decided = async (agentId: string, conversationId: string, privateTo?: string) => {
      const card = request(team, conversationId, agentId);
      const scope = privateTo ? { ...inTeam(privateTo), actorId: agentId } : asAgent(agentId);
      await inScope(db, scope, (tx) => tx.request.createMany({ data: card }));
      await unrestricted((tx) =>
        tx.request.updateMany({
          where: { id: card.id },
          data: {
            state: "allowed",
            allowance: "always",
            decidedBy: ana,
            decidedAt: new Date(),
          },
        }),
      );
      return card;
    };
    const add = (scope: Parameters<typeof inScope>[1], data: ReturnType<typeof grant>) =>
      inScope(db, scope, (tx) => tx.toolGrant.createMany({ data }));
    const shared = await decided(helpdesk, await publicThread(inTeam(ana), helpdesk, true));
    const hidden = await publicThread(inTeam(mira), helpdesk, false);
    const mine = await agent(inTeam(ana));
    const own = await decided(mine, await conversation(inTeam(ana), mine), ana);
    for (const [scope, data] of [
      [asAgent(helpdesk), grant(shared, helpdesk)],
      [inTeam(ana), grant(shared, mira)],
      // Someone else decided about the card.
      [inTeam(mira), grant(shared, mira)],
      [inTeam(ana), grant(shared, ana, { conversationId: hidden })],
      [inTeam(ana), grant(shared, ana, { userId: mira })],
      // A private agent works for one person at a time.
      [inTeam(ana), grant(own, ana)],
    ] as const) {
      await expect(add(scope, data)).rejects.toThrow(/row-level security/u);
    }
    await add(inTeam(ana), grant(shared, ana));
    await add(inTeam(ana), grant(own, ana, { userId: ana }));
    const seen = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => ({
        rules: await tx.agentToolRule.count({ where: { agentId: { in: [helpdesk, mine] } } }),
        grants: await tx.toolGrant.count({ where: { requestId: { in: [shared.id, own.id] } } }),
      }));
    await addRule(inTeam(ana), mine, ana);
    await expect(seen(inTeam(ana))).resolves.toEqual({ rules: 2, grants: 2 });
    await expect(seen(inTeam(leo))).resolves.toEqual({ rules: 1, grants: 1 });
    await expect(seen(asAgent(helpdesk))).resolves.toEqual({ rules: 1, grants: 1 });
    await expect(takeBack(inTeam(leo), own.id)).resolves.toEqual({ count: 0 });
    await expect(takeBack(asAgent(helpdesk), shared.id)).resolves.toEqual({ count: 0 });
    await expect(takeBack(inTeam(mira), shared.id)).resolves.toEqual({ count: 1 });
  });

  it("learns only the ID and the step of the threads that its own works for", async () => {
    const above = (scope: Parameters<typeof inScope>[1], id: string) =>
      inScope(db, scope, (tx) => tx.$queryRaw`SELECT id, step FROM threads_above(${id}::uuid)`);
    const top = await publicThread(inTeam(ana), helpdesk, false);
    const open = await publicAgent(inTeam(kim));
    const middle = await handOver(helpdesk, top, open);
    const last = await handOver(open, middle, open);
    await expect(above(asAgent(open, ana), last)).resolves.toEqual([
      { id: middle, step: 2 },
      { id: top, step: 2 },
    ]);
    await expect(above(asAgent(open, ana), top)).resolves.toEqual([]);
    await expect(above({ userId: jay, workspaceId: forma }, last)).resolves.toEqual([]);
    await inScope(db, asAgent(helpdesk, ana), (tx) =>
      tx.task.updateMany({
        where: { id: middle },
        data: { state: "stopped", endedAt: new Date() },
      }),
    );
    await expect(above(asAgent(open, ana), last)).resolves.toEqual([{ id: middle, step: 2 }]);
  });

  it("locks its workspace like a person does", async () => {
    await expect(
      inScope(
        db,
        asAgent(helpdesk),
        (tx) => tx.$queryRaw`SELECT 1 AS held FROM "workspace" WHERE id = ${team}::uuid FOR SHARE`,
      ),
    ).resolves.toEqual([{ held: 1 }]);
  });
});

const counts = (scope: Parameters<typeof inScope>[1], skillId: string) =>
  inScope(db, scope, async (tx) => [
    await tx.skill.count({ where: { id: skillId } }),
    await tx.skillVersion.count({ where: { skillId } }),
    await tx.skillFile.count({ where: { skillId } }),
  ]);

const filesLeft = (skillId: string) =>
  unrestricted((tx) => tx.skillFile.count({ where: { skillId } }));

describe("a skill", () => {
  let team: string;
  let ana: string;
  let kim: string;
  let ours: string;
  let hers: string;

  const inTeam = (userId: string) => ({ userId, workspaceId: team });
  const as = (agentId: string, privateTo: string | null = null) => ({
    workspaceId: team,
    agentId,
    privateTo,
  });

  beforeAll(async () => {
    [ana, kim] = [await person(), await person()];
    team = await workspace(mira);
    await inScope(db, inTeam(mira), (tx) =>
      addMembers(tx, team, [
        { userId: ana, role: "member" },
        { userId: kim, role: "admin" },
      ]),
    );
    ours = await skill(inTeam(ana));
    hers = await skill(inTeam(ana), true);
  });

  it("shows a team one to everyone and to agents, with its versions and files", async () => {
    const helpdesk = await publicAgent(inTeam(mira));
    for (const scope of [
      inTeam(ana),
      inTeam(kim),
      inTeam(mira),
      { workspaceId: team, agentId: helpdesk, privateTo: null },
    ]) {
      await expect(counts(scope, ours)).resolves.toEqual([1, 1, 1]);
    }
    await expect(counts(inForma(mira), ours)).resolves.toEqual([0, 0, 0]);
  });

  it("shows a Mine one to its person and to nobody else, not even the owner or an agent", async () => {
    const helpdesk = await publicAgent(inTeam(mira));
    await expect(counts(inTeam(ana), hers)).resolves.toEqual([1, 1, 1]);
    // A private agent reads as its person.
    await expect(counts({ ...inTeam(ana), actorId: helpdesk }, hers)).resolves.toEqual([1, 1, 1]);
    for (const scope of [
      inTeam(mira),
      inTeam(kim),
      { workspaceId: team, agentId: helpdesk, privateTo: ana },
    ]) {
      await expect(counts(scope, hers)).resolves.toEqual([0, 0, 0]);
    }
  });

  it("of the team is written by people only, as themselves, and a Mine one by its person only", async () => {
    const helpdesk = await publicAgent(inTeam(mira));
    const asAgent = { workspaceId: team, agentId: helpdesk, privateTo: null };
    for (const [scope, row] of [
      [asAgent, skillRow({ userId: helpdesk, workspaceId: team }, randomUUID(), null)],
      [inTeam(kim), skillRow(inTeam(ana), randomUUID(), null)],
      [inTeam(kim), skillRow(inTeam(kim), randomUUID(), ana)],
      [inForma(mira), skillRow(inTeam(mira), randomUUID(), null)],
    ] as const) {
      await expect(inScope(db, scope, (tx) => tx.skill.createMany({ data: row }))).rejects.toThrow(
        /row-level security/u,
      );
    }
    for (const [scope, id] of [
      [asAgent, ours],
      [inTeam(kim), hers],
      [inForma(mira), ours],
    ] as const) {
      await expect(
        inScope(db, scope, (tx) =>
          tx.skill.updateMany({ where: { id }, data: { archivedAt: new Date() } }),
        ),
      ).resolves.toEqual({ count: 0 });
    }
    for (const add of [
      (tx: Transaction) => tx.skillVersion.createMany({ data: skillVersion(inTeam(kim), hers, 2) }),
      (tx: Transaction) => tx.skillVersion.createMany({ data: skillVersion(inTeam(ana), ours, 2) }),
      (tx: Transaction) => tx.skillFile.createMany({ data: skillFile(team, hers, "a.md") }),
    ]) {
      await expect(inScope(db, inTeam(kim), add)).rejects.toThrow(/row-level security/u);
    }
  });

  it("of a public agent is written by it and shown to whoever can use it", async () => {
    const payroll = await role(inTeam(mira), [ana]);
    const helpdesk = await publicAgent(inTeam(mira), { reads: [payroll] });
    const other = await publicAgent(inTeam(mira));
    /** Signed by `by`, and belonging to `owner`, to the person or to the team. */
    const learn = async (
      scope: Parameters<typeof inScope>[1],
      by: string,
      owner: { agentId?: string; userId?: string },
    ) => {
      const id = randomUUID();
      const author = { userId: by, workspaceId: team };
      await inScope(db, scope, async (tx) => {
        await tx.skill.createMany({ data: { ...skillRow(author, id, null), ...owner } });
        await tx.skillVersion.createMany({ data: skillVersion(author, id, 1) });
        await tx.skillFile.createMany({ data: skillFile(team, id, "notes.md") });
      });
      return id;
    };
    const own = await learn(as(helpdesk), helpdesk, { agentId: helpdesk });
    for (const scope of [inTeam(ana), as(helpdesk), as(helpdesk, kim)]) {
      await expect(counts(scope, own)).resolves.toEqual([1, 1, 1]);
    }
    for (const scope of [inTeam(kim), as(other), inForma(mira)]) {
      await expect(counts(scope, own)).resolves.toEqual([0, 0, 0]);
    }

    for (const [scope, by, owner] of [
      // Not for the team, a person or another agent.
      [as(helpdesk), helpdesk, {}],
      [as(helpdesk, ana), helpdesk, { userId: ana }],
      [as(helpdesk), helpdesk, { agentId: other }],
      // Nobody writes in its name.
      [inTeam(ana), ana, { agentId: helpdesk }],
    ] as const) {
      await expect(learn(scope, by, owner)).rejects.toThrow(/row-level security/u);
    }
    await expect(
      inScope(db, as(other), (tx) =>
        tx.skillVersion.createMany({
          data: skillVersion({ userId: other, workspaceId: team }, own, 2),
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
    const archive = (scope: Parameters<typeof inScope>[1], id: string) =>
      inScope(db, scope, (tx) =>
        tx.skill.updateMany({ where: { id }, data: { archivedAt: new Date() } }),
      );
    for (const [scope, id] of [
      [as(other), own],
      [inTeam(kim), own],
      [as(helpdesk), ours],
    ] as const) {
      await expect(archive(scope, id)).resolves.toEqual({ count: 0 });
    }
    await expect(archive(inTeam(ana), own)).resolves.toEqual({ count: 1 });

    // It goes with its agent.
    await inScope(db, inTeam(mira), (tx) => tx.agent.deleteMany({ where: { id: helpdesk } }));
    await expect(filesLeft(own)).resolves.toBe(0);
  });

  it("cannot belong to an agent and a person", async () => {
    const helper = await agent(inTeam(ana));
    const row = { ...skillRow(inTeam(ana), randomUUID(), ana), agentId: helper };
    await expect(unrestricted((tx) => tx.skill.createMany({ data: row }))).rejects.toThrow(
      /skill_has_one_owner/u,
    );
    const plugin = { workspaceId: team, id: randomUUID(), name: "Post", source: {} };
    await expect(
      unrestricted((tx) =>
        tx.plugin.createMany({ data: { ...plugin, userId: ana, agentId: helper } }),
      ),
    ).rejects.toThrow(/plugin_has_one_owner/u);
  });

  it("of one agent, and its plugin, is kept from every other agent of the same people", async () => {
    const sam = await person();
    await inScope(db, inTeam(mira), (tx) =>
      addMembers(tx, team, [{ userId: sam, role: "member" }]),
    );
    const editors = await role(inTeam(mira), [ana]);
    const users = await role(inTeam(mira), [sam]);
    const [payroll, cleo] = [await agent(inTeam(ana)), await agent(inTeam(ana))];
    const desk = await publicAgent(inTeam(mira), { reads: [users], edits: [editors] });
    const other = await publicAgent(inTeam(mira));
    const add = async (scope: Parameters<typeof inScope>[1], by: string, agentId: string) => {
      const [id, pluginId] = [randomUUID(), randomUUID()];
      const author = { userId: by, workspaceId: team };
      await inScope(db, scope, async (tx) => {
        await tx.plugin.createMany({
          data: { workspaceId: team, id: pluginId, agentId, name: "post-" + id, source: {} },
        });
        await tx.skill.createMany({
          data: { ...skillRow(author, id, null), agentId, pluginId, pluginFolder: id },
        });
        await tx.skillVersion.createMany({ data: skillVersion(author, id, 1) });
        await tx.skillFile.createMany({ data: skillFile(team, id, "notes.md") });
      });
      return { id, pluginId };
    };
    const privately = (agentId: string) => ({ ...inTeam(ana), actorId: agentId });
    const ofPayroll = await add(inTeam(ana), ana, payroll);
    const ofDesk = await add(inTeam(ana), ana, desk);
    for (const [scope, by, agentId] of [
      // Whoever only uses it, or does not see it.
      [inTeam(sam), sam, desk],
      [inTeam(sam), sam, payroll],
      // An agent adds nothing for itself or for another one.
      [privately(cleo), cleo, payroll],
      [privately(payroll), payroll, payroll],
      [as(desk), desk, desk],
    ] as const) {
      await expect(add(scope, by, agentId)).rejects.toThrow(/row-level security/u);
    }
    // Without a plugin only the desk adds one for itself, which is how it learns.
    const learn = (scope: Parameters<typeof inScope>[1], by: string, agentId: string) =>
      inScope(db, scope, async (tx) => {
        const [id, author] = [randomUUID(), { userId: by, workspaceId: team }];
        await tx.skill.createMany({ data: { ...skillRow(author, id, null), agentId } });
        await tx.skillVersion.createMany({ data: skillVersion(author, id, 1) });
      });
    for (const [scope, by, agentId] of [
      [inTeam(sam), sam, desk],
      [inTeam(sam), sam, payroll],
      [privately(cleo), cleo, payroll],
      [privately(payroll), payroll, payroll],
      [as(other), other, desk],
    ] as const) {
      await expect(learn(scope, by, agentId)).rejects.toThrow(/row-level security/u);
    }
    await learn(as(desk), desk, desk);

    const sees = async (
      scope: Parameters<typeof inScope>[1],
      { id, pluginId }: typeof ofPayroll,
    ) => [
      ...(await counts(scope, id)),
      await inScope(db, scope, (tx) => tx.plugin.count({ where: { id: pluginId } })),
    ];
    const [all, nothing] = [
      [1, 1, 1, 1],
      [0, 0, 0, 0],
    ];
    for (const [scope, first, second] of [
      [inTeam(ana), all, all],
      [inTeam(sam), nothing, all],
      // An admin edits every agent.
      [inTeam(kim), all, all],
      [privately(payroll), all, nothing],
      [privately(cleo), nothing, nothing],
      [as(desk, ana), nothing, all],
      [as(other, ana), nothing, nothing],
    ] as const) {
      await expect(sees(scope, ofPayroll)).resolves.toEqual(first);
      await expect(sees(scope, ofDesk)).resolves.toEqual(second);
    }

    const next = (scope: Parameters<typeof inScope>[1], by: string, id: string) =>
      inScope(db, scope, async (tx) => {
        const author = { userId: by, workspaceId: team };
        await tx.skillVersion.createMany({ data: skillVersion(author, id, 2) });
      });
    const change = (scope: Parameters<typeof inScope>[1], { id, pluginId }: typeof ofPayroll) =>
      inScope(db, scope, async (tx) => [
        (await tx.skill.updateMany({ where: { id }, data: { archivedAt: new Date() } })).count,
        (await tx.plugin.deleteMany({ where: { id: pluginId } })).count,
      ]);
    for (const [scope, by, part] of [
      // Sam uses the desk. The desk itself does not change what someone added for it.
      [inTeam(sam), sam, ofDesk],
      [as(desk), desk, ofDesk],
      [privately(payroll), payroll, ofPayroll],
      [privately(cleo), cleo, ofPayroll],
    ] as const) {
      await expect(next(scope, by, part.id)).rejects.toThrow(/row-level security/u);
      await expect(
        inScope(db, scope, (tx) =>
          tx.skillFile.createMany({ data: skillFile(team, part.id, "more.md") }),
        ),
      ).rejects.toThrow(/row-level security/u);
      await expect(change(scope, part)).resolves.toEqual([0, 0]);
    }
    await next(inTeam(ana), ana, ofDesk.id);
    await inScope(db, inTeam(mira), (tx) => tx.agent.deleteMany({ where: { id: desk } }));
    await expect(sees(inTeam(ana), ofDesk)).resolves.toEqual(nothing);
    await expect(filesLeft(ofDesk.id)).resolves.toBe(0);
    await expect(sees(inTeam(ana), ofPayroll)).resolves.toEqual(all);
  });

  it("cannot be given to another person", async () => {
    await expect(
      inScope(db, inTeam(ana), (tx) =>
        tx.skill.updateMany({ where: { id: hers }, data: { userId: kim } }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });

  it("keeps its versions and files as they were, and itself", async () => {
    for (const work of [
      (tx: Transaction) => tx.skillVersion.updateMany({ data: { body: "Rewritten" } }),
      (tx: Transaction) => tx.skillFile.updateMany({ data: { executable: false } }),
      (tx: Transaction) => tx.runSkill.updateMany({ data: { version: 1 } }),
      (tx: Transaction) => tx.skillVersion.deleteMany(),
      (tx: Transaction) => tx.skillFile.deleteMany(),
      (tx: Transaction) => tx.skill.deleteMany(),
    ]) {
      await expect(inScope(db, inTeam(ana), work)).rejects.toThrow(/permission denied/u);
    }
  });

  it("needs a newest version that exists", async () => {
    await expect(
      inScope(db, inTeam(ana), (tx) =>
        tx.skill.updateMany({ where: { id: ours }, data: { version: 2 } }),
      ),
    ).rejects.toThrow(/[Ff]oreign ?[Kk]ey/u);
  });

  it("is on for every agent only if it is a team one", async () => {
    await expect(
      inScope(db, inTeam(ana), (tx) =>
        tx.skill.updateMany({ where: { id: hers }, data: { forAll: true } }),
      ),
    ).rejects.toThrow(/skill_for_all_is_team/u);
  });

  it("has a name of its own among those in use: of the team, and of each person", async () => {
    const named = (userId: string, isMine: boolean, name: string) => {
      const id = randomUUID();
      return inScope(db, inTeam(userId), async (tx) => {
        const row = skillRow(inTeam(userId), id, isMine ? userId : null);
        await tx.skill.createMany({ data: { ...row, name } });
        await tx.skillVersion.createMany({ data: skillVersion(inTeam(userId), id, 1) });
        return id;
      });
    };
    const first = await named(ana, false, "report");
    await expect(named(kim, false, "report")).rejects.toThrow(/[Uu]nique constraint/u);
    await named(ana, true, "report");
    await named(kim, true, "report");
    await expect(named(kim, true, "report")).rejects.toThrow(/[Uu]nique constraint/u);
    await inScope(db, inTeam(kim), (tx) =>
      tx.skill.updateMany({ where: { id: first }, data: { archivedAt: new Date() } }),
    );
    await named(kim, false, "report");
  });

  it("is recorded for a run by whoever sees both, and goes with its workspace", async () => {
    const runId = await conversation(inTeam(ana));
    const use = (userId: string, skillId: string) =>
      inScope(db, inTeam(userId), (tx) =>
        tx.runSkill.createMany({
          data: { workspaceId: team, runId, skillId, version: 1, listed: false },
        }),
      );
    const kims = await skill(inTeam(kim), true);
    await expect(use(kim, ours)).rejects.toThrow(/row-level security/u);
    await expect(use(ana, kims)).rejects.toThrow(/row-level security/u);
    await use(ana, hers);
    await use(ana, ours);
    const seen = (userId: string) => inScope(db, inTeam(userId), (tx) => tx.runSkill.count());
    await expect(seen(ana)).resolves.toBe(2);
    await expect(seen(mira)).resolves.toBe(0);

    await inScope(db, inTeam(mira), (tx) =>
      tx.membership.deleteMany({ where: { workspaceId: team, userId: ana } }),
    );
    await expect(filesLeft(hers)).resolves.toBe(0);
    await expect(filesLeft(ours)).resolves.toBe(1);
    await inScope(db, inTeam(mira), (tx) => tx.workspace.deleteMany({ where: { id: team } }));
    await expect(filesLeft(ours)).resolves.toBe(0);
  });
});

describe("a plugin", () => {
  it("is for everyone or for one person, once by its name, and an agent only reads it", async () => {
    const [owner, ana] = [await person(), await person()];
    const workspaceId = await workspace(owner);
    const as = (userId: string) => ({ workspaceId, userId });
    await inScope(db, as(owner), (tx) =>
      addMembers(tx, workspaceId, [{ userId: ana, role: "member" }]),
    );
    const [ours, hers] = [pluginRow(workspaceId), pluginRow(workspaceId, ana)];
    const add = (userId: string, data: ReturnType<typeof pluginRow>) =>
      inScope(db, as(userId), (tx) => tx.plugin.createMany({ data }));
    await add(ana, ours);
    await add(ana, hers);
    await expect(add(owner, pluginRow(workspaceId))).rejects.toThrow(/[Uu]nique constraint/u);
    await expect(add(ana, pluginRow(workspaceId, ana))).rejects.toThrow(/[Uu]nique constraint/u);
    await expect(add(owner, { ...pluginRow(workspaceId, ana), name: "other" })).rejects.toThrow(
      /row-level security/u,
    );

    const seen = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => (await tx.plugin.findMany()).map(({ id }) => id));
    const helper = await publicAgent(as(owner));
    const agent = { workspaceId, agentId: helper, privateTo: null };
    expect(new Set(await seen(as(ana)))).toEqual(new Set([ours.id, hers.id]));
    expect(await seen(as(owner))).toEqual([ours.id]);
    expect(await seen(agent)).toEqual([ours.id]);
    expect((await inScope(db, agent, (tx) => tx.plugin.deleteMany())).count).toBe(0);
    expect((await inScope(db, as(owner), (tx) => tx.plugin.deleteMany())).count).toBe(1);

    const theirs = { ...skillRow(as(ana), randomUUID(), ana), pluginId: hers.id };
    await inScope(db, as(ana), async (tx) => {
      await tx.skill.createMany({ data: { ...theirs, pluginFolder: "stamps" } });
      await tx.skillVersion.createMany({ data: skillVersion(as(ana), theirs.id, 1) });
    });
    await expect(inScope(db, as(ana), (tx) => tx.plugin.deleteMany())).rejects.toThrow(
      /[Ff]oreign ?[Kk]ey/u,
    );
    await inScope(db, as(owner), (tx) =>
      tx.membership.deleteMany({ where: { workspaceId, userId: ana } }),
    );
    await expect(unrestricted((tx) => tx.plugin.count({ where: { workspaceId } }))).resolves.toBe(
      0,
    );
  });
});

describe("tool accounts", () => {
  it("hides personal grants and attempts even from admins and shows a public agent only its own and the default", async () => {
    const owner = await person();
    const userId = await person();
    const workspaceId = await workspace(owner);
    const scope = { workspaceId, userId: owner };
    const serverId = randomUUID();
    const agentId = await publicAgent(scope);
    const other = await publicAgent(scope);
    const grant = {
      workspaceId,
      serverId,
      sealed: "sealed",
      checkedAt: new Date(),
      scopes: [],
      catalog: { tools: [], skills: [], skillProblem: null },
    };
    await inScope(db, scope, async (tx) => {
      await addMembers(tx, workspaceId, [{ userId, role: "member" }]);
      await tx.mcpServer.create({
        data: {
          workspaceId,
          id: serverId,
          headers: "sealed",
          name: "Mail",
          address: "https://mail.example",
        },
      });
      await tx.connection.createMany({
        data: [null, agentId, other].map((id) => ({
          ...grant,
          agentId: id,
          id: randomUUID(),
          revision: randomUUID(),
          label: id ?? "workspace",
        })),
      });
    });
    await inScope(db, { workspaceId, userId }, async (tx) => {
      await tx.connection.create({
        data: { ...grant, userId, id: randomUUID(), revision: randomUUID(), label: "Personal" },
      });
      await tx.oAuthAttempt.create({
        data: {
          workspaceId,
          serverId,
          userId,
          digest: "state",
          sealed: "sealed",
          expiresAt: new Date(),
        },
      });
      expect(await tx.connection.count()).toBe(1);
      expect((await tx.mcpServer.deleteMany()).count).toBe(0);
    });
    await inScope(db, scope, async (tx) => {
      expect(await tx.connection.count()).toBe(3);
      expect(await tx.oAuthAttempt.count()).toBe(0);
      expect((await tx.connection.deleteMany({ where: { userId } })).count).toBe(0);
    });
    await inScope(db, { workspaceId, agentId, privateTo: userId }, async (tx) => {
      const accounts = await tx.connection.findMany();
      expect(new Set(accounts.map((row) => row.label))).toEqual(new Set(["workspace", agentId]));
      expect((await tx.connection.deleteMany()).count).toBe(0);
      expect(await tx.oAuthAttempt.count()).toBe(0);
    });
  });

  it("keeps a server of one agent and its accounts from every other agent of the same people", async () => {
    const owner = await person();
    const [ana, kim, jo] = [await person(), await person(), await person()];
    const workspaceId = await workspace(owner);
    const as = (userId: string) => ({ workspaceId, userId });
    await inScope(db, as(owner), (tx) =>
      addMembers(tx, workspaceId, [
        { userId: ana, role: "member" },
        { userId: kim, role: "admin" },
        { userId: jo, role: "member" },
      ]),
    );
    const finance = await role(as(owner), [ana]);
    const [payroll, cleo] = [await agent(as(ana)), await agent(as(ana))];
    const [desk, other] = [
      await publicAgent(as(owner), { edits: [finance] }),
      await publicAgent(as(owner)),
    ];
    const row = (agentId: string | null) => ({
      workspaceId,
      id: randomUUID(),
      agentId,
      headers: "sealed",
      name: "Payslips",
      address: "https://payslips.example",
    });
    const [ofPayroll, ofDesk] = [row(payroll), row(desk)];
    const add = (userId: string, data: ReturnType<typeof row>) =>
      inScope(db, as(userId), (tx) => tx.mcpServer.createMany({ data }));
    await add(ana, ofPayroll);
    await add(ana, ofDesk);
    for (const data of [row(payroll), row(desk), row(null)]) {
      await expect(add(jo, data)).rejects.toThrow(/row-level security/u);
    }
    await expect(add(ana, row(null))).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, { ...as(ana), actorId: cleo }, (tx) =>
        tx.mcpServer.createMany({ data: row(payroll) }),
      ),
    ).rejects.toThrow(/row-level security/u);

    const connect = (scope: Parameters<typeof inScope>[1], data: object) =>
      inScope(db, scope, (tx) =>
        tx.connection.createMany({
          data: {
            workspaceId,
            serverId: ofPayroll.id,
            id: randomUUID(),
            revision: randomUUID(),
            label: "Account",
            sealed: "sealed",
            checkedAt: new Date(),
            scopes: [],
            catalog: { tools: [], skills: [], skillProblem: null },
            ...data,
          },
        }),
      );
    await connect(as(ana), { userId: ana });
    await connect(as(ana), { serverId: ofDesk.id, agentId: desk });
    for (const [userId, data] of [
      [jo, { userId: jo }],
      [ana, { serverId: ofDesk.id, userId: ana }],
      [owner, {}],
      [owner, { serverId: ofDesk.id }],
      [owner, { serverId: ofDesk.id, agentId: other }],
    ] as const) {
      await expect(connect(as(userId), data)).rejects.toThrow(/row-level security/u);
    }

    const seen = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => [
        (await tx.mcpServer.findMany()).map(({ id }) => id).toSorted(),
        await tx.connection.count(),
      ]);
    const both = [ofPayroll.id, ofDesk.id].toSorted();
    const publicly = (agentId: string) => ({ workspaceId, agentId, privateTo: ana });
    for (const [scope, servers, accounts] of [
      [as(ana), both, 2],
      [as(owner), both, 1],
      [as(kim), both, 1],
      [as(jo), [ofDesk.id], 0],
      [{ ...as(ana), actorId: payroll }, [ofPayroll.id], 1],
      [{ ...as(ana), actorId: cleo }, [], 0],
      [publicly(desk), [ofDesk.id], 1],
      [publicly(other), [], 0],
    ] as const) {
      expect(await seen(scope)).toEqual([servers, accounts]);
    }

    await expect(
      inScope(db, as(owner), (tx) => tx.mcpServer.updateMany({ data: { agentId: other } })),
    ).rejects.toThrow(/permission denied/u);
    for (const scope of [as(jo), { ...as(ana), actorId: cleo }, publicly(desk)]) {
      expect((await inScope(db, scope, (tx) => tx.mcpServer.deleteMany())).count).toBe(0);
    }
    await inScope(db, as(owner), (tx) => tx.agent.deleteMany({ where: { workspaceId, id: desk } }));
    expect(await seen(as(ana))).toEqual([[ofPayroll.id], 1]);
    expect((await inScope(db, as(ana), (tx) => tx.mcpServer.deleteMany())).count).toBe(1);
    await expect(
      unrestricted((tx) => tx.connection.count({ where: { workspaceId } })),
    ).resolves.toBe(0);
  });
});

describe("a file and a computer", () => {
  let ana: string;
  let kim: string;
  let team: string;
  let helpdesk: string;
  let payroll: string;
  const inTeam = (userId: string) => ({ userId, workspaceId: team });
  const asAgent = (agentId: string, privateTo: string | null = null) => ({
    agentId,
    privateTo,
    workspaceId: team,
  });
  type Scope = Parameters<typeof inScope>[1];
  const countFiles = (scope: Scope) => inScope(db, scope, (tx) => tx.file.count());
  const countComputers = (scope: Scope) => inScope(db, scope, (tx) => tx.computer.count());

  beforeEach(async () => {
    [ana, kim] = [await person(), await person()];
    team = await workspace(mira);
    await inScope(db, inTeam(mira), (tx) =>
      addMembers(tx, team, [
        { userId: ana, role: "member" },
        { userId: kim, role: "admin" },
      ]),
    );
    const finance = await role(inTeam(mira), [ana]);
    helpdesk = await publicAgent(inTeam(ana), { reads: [finance] });
    payroll = await agent(inTeam(ana));
  });

  it("shows a file to whoever uploaded it, and to nobody else before it is sent", async () => {
    await inScope(db, inTeam(ana), (tx) => tx.file.createMany({ data: file(team, ana) }));
    await expect(countFiles(inTeam(ana))).resolves.toBe(1);
    for (const scope of [inTeam(mira), inTeam(kim), asAgent(helpdesk), asAgent(helpdesk, ana)]) {
      await expect(countFiles(scope)).resolves.toBe(0);
    }
    await expect(
      inScope(db, inTeam(kim), (tx) => tx.file.createMany({ data: file(team, ana) })),
    ).rejects.toThrow(/row-level security/u);
  });

  it("shows a file of an agent to nobody else before a message names it", async () => {
    await inScope(db, asAgent(helpdesk), (tx) =>
      tx.file.createMany({ data: file(team, helpdesk) }),
    );
    await expect(countFiles(asAgent(helpdesk))).resolves.toBe(1);
    for (const scope of [inTeam(ana), inTeam(mira), asAgent(payroll)]) {
      await expect(countFiles(scope)).resolves.toBe(0);
    }
  });

  it("shows a sent file to everyone who sees its thread", async () => {
    const [shared, onlyAna] = [
      { ...thread(team, ana, helpdesk, "public"), privateTo: null },
      thread(team, ana, helpdesk, "public"),
    ];
    await inScope(db, inTeam(ana), async (tx) => {
      await tx.conversation.createMany({ data: [shared, onlyAna] });
      await tx.file.createMany({
        data: [file(team, ana, shared.id), file(team, ana, onlyAna.id)],
      });
    });
    await expect(countFiles(inTeam(ana))).resolves.toBe(2);
    // The owner reads everything the agent does, but no Only me thread of someone else.
    await expect(countFiles(inTeam(mira))).resolves.toBe(1);
    await expect(countFiles(inTeam(kim))).resolves.toBe(0);
    await expect(countFiles(asAgent(helpdesk))).resolves.toBe(1);
    await expect(countFiles(asAgent(helpdesk, ana))).resolves.toBe(2);
    await expect(
      inScope(db, inTeam(kim), (tx) => tx.file.createMany({ data: file(team, kim, shared.id) })),
    ).rejects.toThrow(/row-level security/u);
  });

  it("never changes what a file says, nor lets the API delete one", async () => {
    await inScope(db, inTeam(ana), (tx) => tx.file.createMany({ data: file(team, ana) }));
    for (const change of [
      (tx: Transaction) => tx.file.updateMany({ data: { content: Buffer.from("Jay,2") } }),
      (tx: Transaction) => tx.file.updateMany({ data: { by: kim } }),
      (tx: Transaction) => tx.file.deleteMany(),
    ]) {
      await expect(inScope(db, inTeam(ana), change)).rejects.toThrow(/permission denied/u);
    }
  });

  it("deletes a file that nobody sent for a day", async () => {
    const [old, recent] = [file(team, ana), file(team, ana)];
    const sentIn = await conversation(inTeam(ana));
    const sent = file(team, ana, sentIn);
    await inScope(db, inTeam(ana), (tx) => tx.file.createMany({ data: [old, recent, sent] }));
    await unrestricted((tx) =>
      tx.file.updateMany({
        where: { id: { in: [old.id, sent.id] } },
        data: { createdAt: daysAgo(1) },
      }),
    );
    await db.$executeRaw`SELECT purge_unsent_files()`;
    const left = await inScope(db, inTeam(ana), (tx) => tx.file.findMany({ select: { id: true } }));
    expect(left.map(({ id }) => id).toSorted()).toEqual([recent.id, sent.id].toSorted());
  });

  it("shows a device to whoever connected it only, and to no agent", async () => {
    const mine = device(team, ana);
    await inScope(db, inTeam(ana), (tx) => tx.device.createMany({ data: mine }));
    const count = (scope: Scope) => inScope(db, scope, (tx) => tx.device.count());
    await expect(count(inTeam(ana))).resolves.toBe(1);
    for (const scope of [
      inTeam(mira),
      inTeam(kim),
      { userId: ana, workspaceId: forma },
      asAgent(helpdesk),
      asAgent(helpdesk, ana),
      // Her own private agent works with her access, and signs as itself.
      { ...inTeam(ana), actorId: payroll },
    ]) {
      await expect(count(scope)).resolves.toBe(0);
      const { count: removed } = await inScope(db, scope, (tx) =>
        tx.device.deleteMany({ where: { id: mine.id } }),
      );
      expect(removed).toBe(0);
      await expect(
        inScope(db, scope, (tx) => tx.device.createMany({ data: device(team, ana) })),
      ).rejects.toThrow(/row-level security/u);
    }
    await expect(count(inTeam(ana))).resolves.toBe(1);
  });

  it.each(["run", "draft"])("shows a %s on a device to its person only", async (kind) => {
    const mac = device(team, ana);
    const runId = await conversation(inTeam(ana), payroll);
    const shown = recording(team, runId, ana);
    const turn =
      kind === "run"
        ? turnOn(mac, runId)
        : { ...turnOn(mac, runId), claim: -1, runId: null, recordingId: shown.id };
    await inScope(db, inTeam(ana), async (tx) => {
      await tx.device.createMany({ data: mac });
      await tx.recording.createMany({ data: shown });
      await tx.turn.createMany({ data: turn });
      await tx.turnPart.createMany({ data: partOf(turn) });
    });
    const count = (scope: Scope) =>
      inScope(db, scope, async (tx) => [await tx.turn.count(), await tx.turnPart.count()]);
    await expect(count(inTeam(ana))).resolves.toEqual([1, 1]);
    for (const scope of [
      inTeam(mira),
      inTeam(kim),
      { userId: ana, workspaceId: forma },
      asAgent(helpdesk),
      asAgent(helpdesk, ana),
      { ...inTeam(ana), actorId: payroll },
    ]) {
      await expect(count(scope)).resolves.toEqual([0, 0]);
      const removed = await inScope(db, scope, async (tx) => [
        await tx.turnPart.deleteMany(),
        await tx.turn.deleteMany(),
      ]);
      expect(removed).toEqual([{ count: 0 }, { count: 0 }]);
      const other = { ...partOf(turn), number: 2 };
      await expect(
        inScope(db, scope, (tx) => tx.turnPart.createMany({ data: other })),
      ).rejects.toThrow(/row-level security/u);
      await expect(
        inScope(db, scope, (tx) => tx.turn.createMany({ data: { ...turn, id: randomUUID() } })),
      ).rejects.toThrow(/row-level security/u);
    }
    await expect(count(inTeam(ana))).resolves.toEqual([1, 1]);
  });

  it("shows what plans were used for to their person only, to no agent, and for 92 days", async () => {
    const mine = planUsed(team, ana);
    await inScope(db, inTeam(ana), (tx) =>
      tx.planUsage.createMany({ data: [mine, planUsed(team, ana, 91), planUsed(team, ana, 93)] }),
    );
    const count = (scope: Scope) => inScope(db, scope, (tx) => tx.planUsage.count());
    await expect(count(inTeam(ana))).resolves.toBe(3);
    for (const scope of [
      inTeam(mira),
      inTeam(kim),
      { userId: ana, workspaceId: forma },
      asAgent(helpdesk),
      asAgent(helpdesk, ana),
      { ...inTeam(ana), actorId: payroll },
    ]) {
      await expect(count(scope)).resolves.toBe(0);
      const { count: changed } = await inScope(db, scope, (tx) =>
        tx.planUsage.updateMany({ where: { turnId: mine.turnId }, data: { total: 2 } }),
      );
      expect(changed).toBe(0);
      await expect(
        inScope(db, scope, (tx) => tx.planUsage.createMany({ data: planUsed(team, ana) })),
      ).rejects.toThrow(/row-level security/u);
    }
    await db.$executeRaw`SELECT purge_plan_usage()`;
    await expect(count(inTeam(ana))).resolves.toBe(2);
  });

  it("lets a thread run on a device of its own person only", async () => {
    const [mine, theirs] = [device(team, ana), device(team, kim)];
    await inScope(db, inTeam(ana), (tx) => tx.device.createMany({ data: mine }));
    await inScope(db, inTeam(kim), (tx) => tx.device.createMany({ data: theirs }));
    const add = (deviceId: string, privateTo: string | null) =>
      unrestricted((tx) =>
        tx.conversation.createMany({
          data: {
            ...thread(team, ana, helpdesk, "public"),
            privateTo,
            deviceId,
            harness: "scripted",
            model: "works",
          },
        }),
      );
    await expect(add(theirs.id, ana)).rejects.toThrow(/Foreign key/u);
    await expect(add(mine.id, null)).rejects.toThrow(/conversation_model/u);
    await expect(add(mine.id, ana)).resolves.toEqual({ count: 1 });
  });

  it("shows a recording to whoever made it only, for a day, and to no agent", async () => {
    const shared = { ...thread(team, ana, helpdesk, "public"), privateTo: null };
    const count = (scope: Scope) => inScope(db, scope, (tx) => tx.recording.count());
    const add = (userId: string, data: ReturnType<typeof recording>) =>
      inScope(db, inTeam(userId), (tx) => tx.recording.createMany({ data }));
    await inScope(db, inTeam(ana), (tx) => tx.conversation.createMany({ data: shared }));
    const [old, recent] = [recording(team, shared.id, ana), recording(team, shared.id, ana)];
    await add(ana, old);
    await add(ana, recent);
    await expect(count(inTeam(ana))).resolves.toBe(2);
    for (const scope of [
      // The owner reads the thread.
      inTeam(mira),
      inTeam(kim),
      asAgent(helpdesk),
      asAgent(helpdesk, ana),
      { ...inTeam(ana), actorId: payroll },
    ]) {
      await expect(count(scope)).resolves.toBe(0);
    }
    await expect(add(mira, recording(team, shared.id, ana))).rejects.toThrow(/row-level security/u);
    // Kim does not see the thread.
    await expect(add(kim, recording(team, shared.id, kim))).rejects.toThrow(/row-level security/u);

    await unrestricted((tx) =>
      tx.recording.updateMany({ where: { id: old.id }, data: { createdAt: daysAgo(1) } }),
    );
    await expect(count(inTeam(ana))).resolves.toBe(1);
    await db.$executeRaw`SELECT purge_recordings()`;
    await expect(
      unrestricted((tx) => tx.recording.findMany({ where: { workspaceId: team } })),
    ).resolves.toMatchObject([{ id: recent.id }]);
  });

  it("shows the computer of a private agent to its person, and to nobody who runs the workspace", async () => {
    await inScope(db, inTeam(ana), (tx) =>
      tx.computer.createMany({ data: computer(team, payroll, ana) }),
    );
    await expect(countComputers(inTeam(ana))).resolves.toBe(1);
    for (const scope of [inTeam(mira), inTeam(kim), asAgent(helpdesk, ana)]) {
      await expect(countComputers(scope)).resolves.toBe(0);
    }
    await expect(
      inScope(db, inTeam(kim), (tx) =>
        tx.computer.createMany({ data: computer(team, payroll, kim) }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });

  it("shows the computer of a public agent to the agent and to those who can use it", async () => {
    const other = await publicAgent(inTeam(ana));
    await inScope(db, inTeam(ana), (tx) =>
      tx.computer.createMany({ data: computer(team, helpdesk, null) }),
    );
    for (const [scope, count] of [
      [inTeam(ana), 1],
      [inTeam(mira), 1],
      [asAgent(helpdesk), 1],
      [asAgent(helpdesk, ana), 1],
      [inTeam(kim), 0],
      [asAgent(other), 0],
    ] as const) {
      await expect(countComputers(scope)).resolves.toBe(count);
    }
  });

  it("has one computer for a public agent and one for each person with a private one", async () => {
    await inScope(db, inTeam(ana), (tx) => share(tx, team, payroll, kim));
    const add = (userId: string, data: ReturnType<typeof computer>) =>
      inScope(db, inTeam(userId), (tx) => tx.computer.createMany({ data }));
    await add(ana, computer(team, payroll, ana));
    await add(kim, computer(team, payroll, kim));
    await add(ana, computer(team, helpdesk, null));
    await expect(add(ana, computer(team, payroll, ana))).rejects.toThrow(/[Uu]nique/u);
    await expect(add(mira, computer(team, helpdesk, null))).rejects.toThrow(/[Uu]nique/u);
    await expect(
      unrestricted((tx) =>
        tx.computer.createMany({ data: { ...computer(team, helpdesk, null), userId: ana } }),
      ),
    ).rejects.toThrow(/computer_person/u);
  });

  it("tells the worker which computers are gone, whatever took them", async () => {
    await inScope(db, inTeam(ana), (tx) => share(tx, team, payroll, kim));
    const [anas, kims, ours] = [
      computer(team, payroll, ana),
      computer(team, payroll, kim),
      computer(team, helpdesk, null),
    ];
    await inScope(db, inTeam(ana), (tx) => tx.computer.createMany({ data: [anas, ours] }));
    await inScope(db, inTeam(kim), (tx) => tx.computer.createMany({ data: kims }));
    const existing = async () => {
      const ids = [anas.id, kims.id, ours.id, randomUUID()];
      const rows = await db.$queryRaw<
        Array<{ id: string }>
      >`SELECT existing_computers(${ids}::uuid[]) AS id`;
      return rows.map(({ id }) => id).toSorted();
    };
    await expect(existing()).resolves.toEqual([anas.id, kims.id, ours.id].toSorted());
    await inScope(db, inTeam(mira), (tx) =>
      tx.membership.deleteMany({ where: { workspaceId: team, userId: kim } }),
    );
    await expect(existing()).resolves.toEqual([anas.id, ours.id].toSorted());
    await inScope(db, inTeam(mira), (tx) =>
      tx.agent.deleteMany({ where: { workspaceId: team, id: payroll } }),
    );
    await expect(existing()).resolves.toEqual([ours.id]);
    await inScope(db, inTeam(mira), (tx) => tx.workspace.deleteMany({ where: { id: team } }));
    await expect(existing()).resolves.toEqual([]);
  });
});

/** With a run that has a thread. Without `privateTo`, it is for everyone who can use its agent. */
async function routine(
  { workspaceId, userId }: { workspaceId: string; userId: string },
  agentId: string,
  privateTo: string | null,
) {
  const [id, runId, conversationId] = [randomUUID(), randomUUID(), randomUUID()];
  const nextAt = new Date("2100-01-01T09:00:00Z");
  const scope = { workspaceId, agentId, privateTo };
  await inScope(db, scope, async (tx) => {
    await tx.routine.createMany({
      data: {
        workspaceId,
        id,
        agentId,
        agentKind: "public",
        privateTo,
        ownerId: userId,
        name: "Weekly",
        instruction: "Look.",
        when: [],
        nextAt,
      },
    });
    await tx.conversation.createMany({
      data: {
        workspaceId,
        id: conversationId,
        agentId,
        agentKind: "public",
        privateTo,
        startedBy: agentId,
        title: "Weekly",
      },
    });
    await tx.routineRun.createMany({
      data: {
        workspaceId,
        id: runId,
        routineId: id,
        conversationId,
        dueAt: nextAt,
        startedBy: "time",
      },
    });
  });
  return { id, runId, conversationId };
}

const readNews = (workspaceId: string, routineId: string, userId: string) => ({
  workspaceId,
  routineId,
  userId,
  readAt: new Date(),
});

const watch = (workspaceId: string, routineId: string) => ({
  workspaceId,
  routineId,
  start: "start",
  server: randomUUID(),
  seen: { kind: "list", entries: [] },
  seenAt: new Date(),
  nextAt: new Date("2100-01-01T09:00:00Z"),
});

const idea = (workspaceId: string, conversationId: string) => ({
  workspaceId,
  id: randomUUID(),
  conversationId,
  content: { name: "Quiet deals" },
});

const routineCounts = (scope: Parameters<typeof inScope>[1], id: string) =>
  inScope(db, scope, async (tx) => [
    await tx.routine.count({ where: { id } }),
    await tx.routineRun.count({ where: { routineId: id } }),
  ]);

describe("a routine", () => {
  let kim: string;
  beforeAll(async () => {
    kim = await person();
    await inScope(db, inForma(mira), (tx) =>
      addMembers(tx, forma, [{ userId: kim, role: "member" }]),
    );
  });

  it("for one person is there for them and their agent alone", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, mira);
    await expect(routineCounts(inForma(mira), id)).resolves.toEqual([1, 1]);
    await expect(
      routineCounts({ workspaceId: forma, agentId, privateTo: mira }, id),
    ).resolves.toEqual([1, 1]);
    for (const scope of [
      inForma(kim),
      { workspaceId: forma, agentId, privateTo: null },
      { workspaceId: forma, agentId, privateTo: kim },
      { workspaceId: forma, agentId: await publicAgent(inForma(mira)), privateTo: mira },
      { userId: jay, workspaceId: juniper },
    ]) {
      await expect(routineCounts(scope, id)).resolves.toEqual([0, 0]);
    }
  });

  it("for everyone is there for all who can use its agent, and for no other workspace", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, null);
    await expect(routineCounts(inForma(kim), id)).resolves.toEqual([1, 1]);
    await expect(
      routineCounts({ workspaceId: forma, agentId, privateTo: null }, id),
    ).resolves.toEqual([1, 1]);
    await expect(routineCounts({ userId: jay, workspaceId: juniper }, id)).resolves.toEqual([0, 0]);
  });

  it("is found by its words only by whoever sees it", async () => {
    const agentId = await publicAgent(inForma(mira));
    const [{ id: own }, { id: everyones }] = [
      await routine(inForma(mira), agentId, mira),
      await routine(inForma(mira), agentId, null),
    ];
    const passage = { heading: "Weekly", text: "Look." };
    const asAgent = { workspaceId: forma, agentId, privateTo: null };
    for (const [scope, routineId] of [
      [inForma(mira), own],
      [{ ...asAgent, privateTo: mira }, own],
      [inForma(kim), everyones],
      [asAgent, everyones],
    ] as const) {
      await expect(passagesOf(scope, { routineId })).resolves.toMatchObject([passage]);
    }
    for (const [scope, routineId] of [
      [inForma(kim), own],
      [asAgent, own],
      [inJuniper(), everyones],
      [{}, everyones],
    ] as const) {
      await expect(passagesOf(scope, { routineId })).resolves.toEqual([]);
    }
    await inScope(db, inForma(mira), (tx) =>
      tx.routine.updateMany({ where: { id: own }, data: { name: "Monthly" } }),
    );
    await expect(passagesOf(inForma(mira), { routineId: own })).resolves.toMatchObject([
      { heading: "Monthly", text: "Look." },
    ]);
  });

  it("in Trash is off, says so only to its own workspace, and is gone after 30 days", async () => {
    const agentId = await publicAgent(inForma(mira));
    const [{ id }, { id: recent }] = [
      await routine(inForma(mira), agentId, null),
      await routine(inForma(mira), agentId, null),
    ];
    const trash = (routineId: string, days: number, state: "on" | "paused" = "paused") =>
      unrestricted((tx) =>
        tx.routine.updateMany({
          where: { id: routineId },
          data: {
            state,
            ...(state === "paused" && { nextAt: null }),
            trashedAt: new Date(Date.now() - days * 24 * 60 * 60 * 1000),
          },
        }),
      );
    const isTrashed = (scope: Parameters<typeof inScope>[1]) =>
      inScope(
        db,
        scope,
        (tx) => tx.$queryRaw`SELECT routine_is_trashed(${recent}::uuid) AS "isTrashed"`,
      );
    await expect(trash(id, 0, "on")).rejects.toThrow(/routine_in_trash_is_off/u);
    await expect(isTrashed(inForma(mira))).resolves.toEqual([{ isTrashed: false }]);
    await trash(recent, 29.99);
    await trash(id, 30.01);
    // An agent that does a part of its work may not see the routine, and it counts for it too.
    const elsewhere = { workspaceId: forma, agentId: await publicAgent(inForma(mira)) };
    for (const scope of [inForma(mira), { ...elsewhere, privateTo: null }]) {
      await expect(isTrashed(scope)).resolves.toEqual([{ isTrashed: true }]);
    }
    await expect(isTrashed(inJuniper())).resolves.toEqual([{ isTrashed: false }]);
    await expect(routineCounts(inForma(mira), recent)).resolves.toEqual([1, 1]);
    await expect(routineCounts(inForma(mira), id)).resolves.toEqual([0, 0]);
    await db.$queryRaw`SELECT purge_expired_routines()::text`;
    const kept = await unrestricted((tx) =>
      tx.routine.findMany({ where: { id: { in: [id, recent] } }, select: { id: true } }),
    );
    expect(kept).toEqual([{ id: recent }]);
  });

  it("cannot be written, changed or deleted by someone who cannot see it", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, mira);
    const changed = await inScope(db, inForma(kim), async (tx) => [
      await tx.routine.updateMany({ where: { id }, data: { name: "Taken" } }),
      await tx.routine.deleteMany({ where: { id } }),
    ]);
    expect(changed).toEqual([{ count: 0 }, { count: 0 }]);
    await expect(
      inScope(db, inForma(kim), (tx) =>
        tx.routine.createMany({
          data: {
            workspaceId: forma,
            id: randomUUID(),
            agentId,
            agentKind: "public",
            privateTo: mira,
            ownerId: mira,
            name: "Taken",
            instruction: "Look.",
            when: [],
            nextAt: new Date(),
          },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });

  it("stays for whom it was added, theirs, and where it answers", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id, conversationId } = await routine(inForma(mira), agentId, mira);
    for (const data of [{ privateTo: null }, { ownerId: kim }, { answersIn: conversationId }]) {
      await expect(
        inScope(db, inForma(mira), (tx) => tx.routine.updateMany({ where: { id }, data })),
      ).rejects.toThrow(/permission denied/u);
    }
  });

  it("tells what is under way to its own workspace alone", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id, runId, conversationId } = await routine(inForma(mira), agentId, mira);
    await inScope(db, inForma(mira), async (tx) => {
      const run = { workspaceId: forma, conversationId, forId: mira, agentVersion: 1 };
      await tx.run.createMany({
        data: { ...run, id: runId, requestId: runId, routineRunId: runId, jobId: randomUUID() },
      });
    });
    const told = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => {
        const open = await tx.$queryRaw<Array<unknown>>`SELECT * FROM routine_open(${id}::uuid)`;
        return open.length;
      });
    await expect(told(inForma(mira))).resolves.toBe(1);
    // A task below it can be out of sight, so it reads past the policies inside its workspace.
    await expect(told({ workspaceId: forma, agentId, privateTo: null })).resolves.toBe(1);
    await expect(told({ userId: jay, workspaceId: juniper })).resolves.toBe(0);
  });

  it("shows a time without a thread to whoever sees the routine, and it says why", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, mira);
    const missed = {
      workspaceId: forma,
      id: randomUUID(),
      routineId: id,
      dueAt: new Date("2099-12-31T09:00:00Z"),
      startedBy: "time" as const,
    };
    const outcome = { kind: "missed", because: "off" };
    const add = (scope: Parameters<typeof inScope>[1], more: object = {}) =>
      inScope(db, scope, (tx) => tx.routineRun.createMany({ data: { ...missed, ...more } }));
    await expect(add(inForma(mira))).rejects.toThrow(/routine_run_thread/u);
    await expect(add(inForma(mira), { outcome })).rejects.toThrow(/routine_run_outcome/u);
    const ended = { outcome, endedAt: new Date() };
    await expect(add(inForma(kim), ended)).rejects.toThrow(/row-level security/u);
    await add(inForma(mira), ended);
    await expect(routineCounts(inForma(mira), id)).resolves.toEqual([1, 2]);
    await expect(routineCounts(inForma(kim), id)).resolves.toEqual([0, 0]);
  });

  it("shows what it watches only to whoever sees it, and that goes with it for good", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, mira);
    const data = watch(forma, id);
    const add = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.routineWatch.createMany({ data }));
    await expect(add(inForma(kim))).rejects.toThrow(/row-level security/u);
    await add(inForma(mira));
    const seen = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.routineWatch.count({ where: { routineId: id } }));
    await expect(seen(inForma(mira))).resolves.toBe(1);
    await expect(seen({ workspaceId: forma, agentId, privateTo: mira })).resolves.toBe(1);
    for (const scope of [
      inForma(kim),
      { workspaceId: forma, agentId, privateTo: null },
      inJuniper(),
    ]) {
      await expect(seen(scope)).resolves.toBe(0);
    }
    await unrestricted((tx) => tx.routine.deleteMany({ where: { id } }));
    await expect(
      unrestricted((tx) => tx.routineWatch.count({ where: { routineId: id } })),
    ).resolves.toBe(0);
  });

  it("shows what an agent suggested to whoever sees its thread, and nobody changes what it says", async () => {
    const agentId = await publicAgent(inForma(mira));
    const own = await publicThread(inForma(mira), agentId, false);
    const shared = await publicThread(inForma(mira), agentId, true);
    const [secret, open] = [idea(forma, own), idea(forma, shared)];
    const add = (scope: Parameters<typeof inScope>[1], data: ReturnType<typeof idea>) =>
      inScope(db, scope, (tx) => tx.routineSuggestion.createMany({ data }));
    await expect(add({ workspaceId: forma, agentId, privateTo: null }, secret)).rejects.toThrow(
      /row-level security/u,
    );
    await add({ workspaceId: forma, agentId, privateTo: mira }, secret);
    await add({ workspaceId: forma, agentId, privateTo: null }, open);
    const seen = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, async (tx) => {
        const rows = await tx.routineSuggestion.findMany({
          where: { id: { in: [secret.id, open.id] } },
        });
        return rows.map(({ id }) => (id === open.id ? "open" : "secret")).toSorted();
      });
    await expect(seen(inForma(mira))).resolves.toEqual(["open", "secret"]);
    await expect(seen(inForma(kim))).resolves.toEqual(["open"]);
    await expect(seen({ workspaceId: forma, agentId, privateTo: null })).resolves.toEqual(["open"]);
    await expect(seen(inJuniper())).resolves.toEqual([]);
    const change = (userId: string, id: string, data: object) =>
      inScope(db, inForma(userId), (tx) =>
        tx.routineSuggestion.updateMany({ where: { id }, data }),
      );
    const dismissed = { state: "dismissed", settledBy: kim };
    await expect(change(kim, secret.id, dismissed)).resolves.toEqual({ count: 0 });
    await expect(change(kim, open.id, dismissed)).resolves.toEqual({ count: 1 });
    await expect(change(mira, secret.id, { state: "added" })).rejects.toThrow(
      /routine_suggestion_settled/u,
    );
    await expect(change(mira, secret.id, { content: {} })).rejects.toThrow(/permission denied/u);
    await unrestricted((tx) => tx.conversation.deleteMany({ where: { id: shared } }));
    await expect(seen(inForma(mira))).resolves.toEqual(["secret"]);
  });

  it("knows which IDs its own workspace wrote in runs of routines, and says no more", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { runId, conversationId } = await routine(inForma(mira), agentId, mira);
    const step = {
      messages: [
        { content: [{ type: "tool-call", toolCallId: "one", input: { reply: "asked-1" } }] },
      ],
    };
    const result = { step: 1, toolCallId: "one", tool: "mail_send", output: { sent: "made-1" } };
    const read = { ...result, tool: "find_issues", output: { found: "read-1" } };
    await inScope(db, inForma(mira), async (tx) => {
      const run = { workspaceId: forma, conversationId, forId: mira, agentVersion: 1 };
      await tx.run.createMany({
        data: { ...run, id: runId, requestId: runId, routineRunId: runId, jobId: randomUUID() },
      });
      const event = { workspaceId: forma, conversationId, runId, words: "" };
      await tx.event.createMany({
        data: [
          { ...event, position: 1, kind: "step", content: step },
          { ...event, position: 2, kind: "result", content: result },
          { ...event, position: 3, kind: "result", content: read },
        ],
      });
    });
    const written = (scope: Parameters<typeof inScope>[1], since = new Date(Date.now() - 60_000)) =>
      inScope(
        db,
        scope,
        (tx) => tx.$queryRaw`
          SELECT * FROM written_by_routines(
            ARRAY['made-1', 'asked-1', 'read-1', 'made'], ${since}::timestamptz, ARRAY['find_issues']
          ) ORDER BY "id" COLLATE "C"`,
      );
    const all = [
      { id: "asked-1", isMade: false },
      { id: "made-1", isMade: true },
    ];
    await expect(written(inForma(mira))).resolves.toEqual(all);
    // It wrote in a thread for one person, and a routine for everyone must know it too.
    await expect(written({ workspaceId: forma, agentId, privateTo: null })).resolves.toEqual(all);
    await expect(written(inForma(mira), new Date(Date.now() + 60_000))).resolves.toEqual([]);
    await expect(written(inJuniper())).resolves.toEqual([]);
    await expect(written({})).resolves.toEqual([]);
  });

  it("tells the others whom someone chose, while they can use its agent", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, null);
    const { id: own } = await routine(inForma(mira), agentId, mira);
    const lea = await person();
    await inScope(db, inForma(mira), (tx) =>
      addMembers(tx, forma, [{ userId: lea, role: "member" }]),
    );
    const add = (scope: Parameters<typeof inScope>[1], routineId: string, userId: string) =>
      inScope(db, scope, (tx) =>
        tx.routineOwner.createMany({ data: { workspaceId: forma, routineId, userId } }),
      );
    await add(inForma(mira), id, lea);
    // Nobody else hears of a routine for one person.
    await expect(add(inForma(mira), own, lea)).rejects.toThrow(/row-level security/u);
    await expect(add(inForma(kim), own, kim)).rejects.toThrow(/row-level security/u);
    await expect(add(inJuniper(), id, jay)).rejects.toThrow(/row-level security/u);
    const seen = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.routineOwner.count({ where: { routineId: id } }));
    await expect(seen(inForma(kim))).resolves.toBe(1);
    await expect(seen(inJuniper())).resolves.toBe(0);

    const owners = (routineId: string) =>
      inScope(db, inForma(mira), async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT routine_owners(${routineId}::uuid) AS "id"`;
        return rows.map((row) => row.id).toSorted();
      });
    await expect(owners(id)).resolves.toEqual([mira, lea].toSorted());
    await expect(owners(own)).resolves.toEqual([mira]);
    await inScope(db, inForma(mira), (tx) =>
      tx.membership.deleteMany({ where: { workspaceId: forma, userId: lea } }),
    );
    await expect(owners(id)).resolves.toEqual([mira]);
  });

  it("keeps what someone has read of it to them", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, null);
    const { id: hidden } = await routine(inForma(mira), agentId, mira);
    const read = (userId: string, data: ReturnType<typeof readNews>) =>
      inScope(db, inForma(userId), (tx) => tx.routineRead.createMany({ data }));
    await read(mira, readNews(forma, id, mira));
    await expect(read(kim, readNews(forma, id, mira))).rejects.toThrow(/row-level security/u);
    await expect(read(kim, readNews(forma, hidden, kim))).rejects.toThrow(/row-level security/u);
    const seen = (scope: Parameters<typeof inScope>[1]) =>
      inScope(db, scope, (tx) => tx.routineRead.count({ where: { routineId: id } }));
    await expect(seen(inForma(mira))).resolves.toBe(1);
    await expect(seen(inForma(kim))).resolves.toBe(0);
    await expect(seen({ workspaceId: forma, agentId, privateTo: null })).resolves.toBe(0);
  });

  it("gets what is allowed in it from someone who sees it, also on a card that expired", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, null);
    const { id: hidden } = await routine(inForma(mira), agentId, mira);
    const threadId = await publicThread(inForma(mira), agentId, true);
    const asked = async () => {
      const card = request(forma, threadId, agentId);
      const asAgent = { workspaceId: forma, agentId, privateTo: null };
      await inScope(db, asAgent, (tx) => tx.request.createMany({ data: card }));
      return card;
    };
    const [open, expired] = [await asked(), await asked()];
    await unrestricted((tx) =>
      tx.request.updateMany({
        where: { id: expired.id },
        data: { state: "expired", decidedAt: new Date() },
      }),
    );
    const allow = (userId: string, card: typeof open, routineId: string) =>
      inScope(db, inForma(userId), (tx) =>
        tx.toolGrant.createMany({ data: grant(card, userId, { routineId }) }),
      );
    await expect(allow(kim, open, id)).rejects.toThrow(/row-level security/u);
    await expect(allow(kim, expired, hidden)).rejects.toThrow(/row-level security/u);
    await allow(kim, expired, id);
    await expect(
      inScope(db, inForma(mira), (tx) => tx.toolGrant.count({ where: { routineId: id } })),
    ).resolves.toBe(1);
  });

  it("says who paused it only when a person of its workspace did", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, null);
    const change = (data: Prisma.RoutineUncheckedUpdateManyInput) =>
      inScope(db, inForma(kim), (tx) => tx.routine.updateMany({ where: { id }, data }));
    await expect(change({ pausedBy: kim })).rejects.toThrow(/routine_paused_by/u);
    const paused = { state: "paused" as const, nextAt: null, pausedBy: kim };
    await expect(change({ ...paused, pausedBecause: "too_long" })).rejects.toThrow(
      /routine_paused_by/u,
    );
    await expect(change({ ...paused, pausedBy: jay })).rejects.toThrow(/foreign ?key/iu);
    await expect(change(paused)).resolves.toEqual({ count: 1 });
  });

  it("has one run for each time, and a next time only while it is on", async () => {
    const agentId = await publicAgent(inForma(mira));
    const { id } = await routine(inForma(mira), agentId, mira);
    await expect(
      inScope(db, inForma(mira), (tx) =>
        tx.routine.updateMany({ where: { id }, data: { state: "paused" } }),
      ),
    ).rejects.toThrow(/routine_only_on_has_next/u);
    await expect(
      inScope(db, inForma(mira), async (tx) => {
        const run = await tx.routineRun.findFirstOrThrow({ where: { routineId: id } });
        await tx.routineRun.createMany({
          data: { ...run, id: randomUUID(), outcome: Prisma.DbNull },
        });
      }),
    ).rejects.toThrow(/Unique constraint/u);
  });
});

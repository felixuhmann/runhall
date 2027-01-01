import { randomUUID } from "node:crypto";
import { api, sawOf } from "@company/shared";
import type { Contract } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { contracts } from "./contracts.ts";
import {
  addPage,
  askingComputer,
  askNew,
  browser,
  connectModels,
  found,
  gitHub,
  helperOf,
  invite,
  join,
  mailTo,
  modelServer,
  newEmail,
  newView,
  person,
  problem,
  stored,
  unrestricted,
  viewOf,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { FRIDAY } from "./routines.ts";

const OPEN = new Set([
  "health.read",
  "accounts.signUpPolicy",
  "accounts.previewInvitation",
  "accounts.signUpInvited",
  "devices.request",
]);
const FOUNDING = "workspaces.create";
const inWorkspace = contracts.filter(
  ([name, { path }]) => path.includes(":workspaceId") && name !== FOUNDING,
);

const payroll = {
  name: "Payroll",
  face: "🧮",
  instructions: "Prepare payroll",
  model: null,
  skillIds: [],
};
const team = { kind: "team" as const };
const report = { name: "report", description: "Writes it", body: "Write it.", files: [] };
const teamReport = {
  ...report,
  audience: team,
  files: [{ path: "notes.md", content: btoa("Notes"), isExecutable: false }],
};
const repository = "team/isolation";
const place = { owner: "team", repo: "isolation", ref: "main", path: "", target: "tree" } as const;
const skillFile = (text: string, name = "installed") => ({
  "SKILL.md": `---\nname: ${name}\ndescription: ${text}\n---\n${text}`,
});
const firstCommit = gitHub.push(repository, skillFile("One"));
const secondCommit = gitHub.push(repository, skillFile("Two"));
const otherCommit = gitHub.push("team/other", skillFile("Other", "other"));
const pluginCommit = gitHub.push("team/plugin", {
  "plugin.json": JSON.stringify({
    name: "post",
    $schema: "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
  }),
  "skills/stamps/SKILL.md": skillFile("Stamps", "stamps")["SKILL.md"],
});

const newIssue = () => ({
  id: randomUUID(),
  title: "Invoice",
  body: "",
  status: "todo" as const,
  priority: "none" as const,
  assigneeId: null,
  dueOn: null,
  parent: null,
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
});

const newProject = () => ({
  id: randomUUID(),
  name: "Salaries",
  summary: null,
  leadId: null,
  status: "backlog" as const,
  startOn: null,
  targetOn: null,
  companyId: null,
});

const newUpdate = () => ({ id: randomUUID(), health: "at_risk" as const, body: "Taken" });

const newCompany = () => ({
  id: randomUUID(),
  name: "Salaries",
  website: null,
  about: null,
  relationship: "prospect" as const,
  ownerId: null,
  labelIds: [],
});

const newContact = () => ({
  id: randomUUID(),
  name: "Salaries",
  role: null,
  company: { kind: "none" as const },
  emails: [],
  phone: null,
  link: null,
  ownerId: null,
  doNotContact: false,
});

const newDeal = (companyId: string, stageId: string) => ({
  id: randomUUID(),
  name: "Salaries",
  description: "",
  companyId,
  stageId,
  ownerId: null,
  once: 100,
  monthly: null,
  closesOn: null,
  source: null,
  sentById: null,
  contactIds: [],
  labelIds: [],
});

/** Valid input for each endpoint that takes any. An endpoint missing here fails its test. */
const mail = {
  name: "Mail",
  address: modelServer.origin + "/mail/guest",
  agentId: null,
  headers: {},
};
const newImport = (fileId: string) => ({
  kind: "company" as const,
  fileId,
  columns: ["name"],
  stages: {},
});
const newCall = (companyId: string) => ({
  kind: "call" as const,
  id: randomUUID(),
  about: { kind: "company" as const, id: companyId },
  body: "They pay in May.",
  day: "2026-12-18",
  contactIds: [],
});
const inputs = (
  workspaceId: string,
  memberId: string,
  connectionId: string,
  grantRevision: string,
  helperId: string,
  pluginPart: string,
  publicAgentId: string,
  review: string,
  asking: { requestId: string; code: string },
  waitingRun: { runId: string; claim: number },
  [companyId, stageId]: [string, string],
  [customersId, companyState, contactState]: [string, string, string],
) =>
  new Map<string, unknown>([
    ["threads.markRead", { through: "2026-12-27T09:00:00.000Z" }],
    ["toolServers.add", mail],
    ["plugins.remove", { parts: [pluginPart] }],
    [
      "toolServers.connect",
      {
        owner: { kind: "me" },
        revision: grantRevision,
        label: "My mail",
        requestId: randomUUID(),
        returnTo: `/w/${workspaceId}/connections/mcp-servers`,
        method: { kind: "discover", clientId: null },
      },
    ],
    [
      "toolServers.changeAccount",
      {
        owner: { kind: "me" },
        revision: grantRevision,
        action: { kind: "revoke" },
      },
    ],
    ["toolServers.setToolsOfAgent", { base: 1, tools: [] }],
    ["workspaces.edit", { name: "Taken", timeZone: "Europe/Vienna", issuePrefix: "TAK" }],
    ["workspaces.transferOwnership", { userId: memberId }],
    ["people.changeRole", { role: "admin" }],
    ["people.invite", { email: newEmail(), role: "member" }],
    ["pages.create", { title: "New", body: "", parentId: null, access: { kind: "everyone" } }],
    ["people.saveReadRole", { name: "Taken", unrestricted: true, memberIds: [memberId] }],
    ["issues.list", { since: null }],
    ["issues.create", newIssue()],
    ["issues.saveText", { title: "Taken", body: "Taken", baseRevision: 1 }],
    ["labels.create", { id: randomUUID(), name: "Taken" }],
    ["labels.rename", { name: "Taken" }],
    ["views.create", newView()],
    ["views.rename", { name: "Taken" }],
    ["views.update", { kind: "issue", revision: 1, settings: viewOf({ layout: "board" }) }],
    ["issues.change", { property: "priority", from: "none", to: "high" }],
    ["projects.create", newProject()],
    ["projects.change", { property: "name", from: "Salaries", to: "Taken" }],
    ["projects.postUpdate", newUpdate()],
    ["objectives.create", newProject()],
    ["objectives.change", { property: "name", from: "Salaries", to: "Taken" }],
    ["objectives.postUpdate", newUpdate()],
    ["companies.create", newCompany()],
    ["companies.change", { property: "name", from: "Salaries", to: "Taken" }],
    ["contacts.create", newContact()],
    ["contacts.change", { property: "name", from: "Salaries", to: "Taken" }],
    ["deals.create", newDeal(companyId, stageId)],
    ["deals.change", { property: "name", from: "Salaries", to: "Taken" }],
    [
      "deals.close",
      {
        to: "lost",
        id: randomUUID(),
        on: "2026-12-01",
        reason: "price",
        note: null,
        followUps: [],
      },
    ],
    ["deals.startRenewal", { id: randomUUID() }],
    ["salesActivity.log", newCall(companyId)],
    ["salesActivity.change", { kind: "logged", body: "Taken", day: "2026-12-19", contactIds: [] }],
    ["salesActivity.follow", { about: { kind: "company", id: companyId }, following: false }],
    ["salesActivity.markRead", { about: { kind: "company", id: companyId }, through: 1 }],
    ["salesImports.preview", { ...newImport(customersId), columns: null }],
    ["salesImports.start", { ...newImport(customersId), id: randomUUID() }],
    ["companies.merge", { take: [], state: companyState }],
    ["contacts.merge", { take: [], state: contactState }],
    ["salesFields.changeSettings", { change: "currency", from: "EUR", to: "USD" }],
    ["issues.comment", { id: randomUUID(), parentId: null, body: "Taken" }],
    ["issues.editComment", { body: "Taken" }],
    ["issues.follow", { following: false }],
    ["issues.markRead", { through: 1 }],
    ["pages.move", { parentId: null, afterId: null }],
    ["pages.save", { title: "Taken", body: "Taken", baseRevision: 1 }],
    [
      "pages.setAccess",
      {
        access: { kind: "selected", readerIds: [memberId], roleIds: [] },
        base: { kind: "everyone" },
      },
    ],
    ["pages.complete", { before: "Salaries are", after: "" }],
    ["pages.rewrite", { text: "Taken", instruction: "Make it shorter" }],
    ["search.find", { query: "salaries" }],
    [
      "models.saveConnection",
      {
        name: "Taken",
        address: modelServer.address,
        key: null,
      },
    ],
    ["models.add", { name: "needs-key" }],
    ["models.remove", { name: "works" }],
    ["agents.create", { ...payroll, access: { kind: "private" } }],
    [
      "agents.save",
      {
        name: "Taken",
        face: "🧮",
        instructions: "Taken",
        model: null,
        skillIds: [],
        base: { version: 1, name: "Payroll", face: "🧮" },
      },
    ],
    ["agents.restore", { base: 1 }],
    ["agents.share", { userIds: [memberId] }],
    ["agents.setRoles", { reads: [], edits: [], base: { reads: [], edits: [] } }],
    ["learning.setLearns", { learns: false }],
    ["agents.update", { version: 1 }],
    ["agents.saveNote", { text: "Taken", baseRevision: 0 }],
    ["pages.restoreRevision", { baseRevision: 1 }],
    ["agentTools.set", { rule: "off", base: "ask" }],
    ["requests.decide", { decision: "decline", reason: null }],
    [
      "conversations.ask",
      { agentId: helperId, shared: false, question: "Who?", files: [], skills: [] },
    ],
    ["conversations.say", { id: randomUUID(), text: "Only 2026", files: [], skills: [] }],
    ["skills.create", teamReport],
    ["skills.save", { ...report, base: 1, reason: "", body: "Taken" }],
    ["skills.restore", { base: 1 }],
    ["skills.copy", { id: randomUUID(), version: 1, name: "copied", audience: team }],
    ["skills.setForAll", { forAll: true }],
    ["skills.setForAgent", { isOn: true }],
    ["skills.check", { isAsked: true }],
    ["skills.readUpdate", { base: 1, commit: secondCommit }],
    ["skills.applyUpdate", { base: 1, commit: secondCommit }],
    ["skills.readFile", { path: "notes.md" }],
    ["skills.preview", { kind: "github", link: `https://github.com/${repository}` }],
    [
      "skills.install",
      {
        from: { kind: "github", source: { ...place, repo: "other" }, commit: otherCommit },
        audience: team,
        servers: [],
        skills: [{ id: randomUUID(), base: null, path: "" }],
      },
    ],
    ["threads.previewShare", { agentId: publicAgentId }],
    ["threads.share", { id: randomUUID(), agentId: publicAgentId, review, leftOut: [], files: [] }],
    ["runs.stop", { runId: randomUUID() }],
    [
      "threads.continueOnCompany",
      { id: randomUUID(), ...waitingRun, model: { connectionId, model: "works" } },
    ],
    ["threads.list", { agentId: helperId, place: "active", after: null }],
    ["threads.organize", { action: "rename", title: "Taken", base: null }],
    ["models.setDefault", { connectionId, model: "works" }],
    ["models.setBudget", { budget: { unit: "usd", amount: 20 } }],
    ["spending.setPersonBudget", { budget: { unit: "usd", amount: 20 } }],
    ["spending.read", { month: null, whose: { kind: "person", id: memberId } }],
    ["spending.readOwn", { month: null }],
    ["devices.readPlanUsage", { period: "7d" }],
    ["devices.allow", { ...asking, userId: owner.id }],
    ["recordings.answerDraft", { answer: "Ours" }],
    [
      "routines.create",
      {
        id: randomUUID(),
        agentId: publicAgentId,
        name: "Salaries",
        instruction: "Read the salaries.",
        when: [FRIDAY],
        isShared: true,
        runsLeft: null,
        computer: null,
        alsoHear: [],
      },
    ],
    ["routines.edit", { revision: 1, changes: { name: "Taken" } }],
    ["routines.change", { change: "pause" }],
    ["routines.start", { runId: randomUUID() }],
    ["routines.readHistory", { before: null }],
    ["routines.markRead", { through: "2026-12-27T09:00:00.000Z" }],
    [
      "recordings.saveDraft",
      {
        skillId: randomUUID(),
        name: "send-order",
        description: "Sends an order.",
        body: "1. Send it.",
        audience: { kind: "mine" },
        files: [],
      },
    ],
  ]);

const FROM_GITHUB = new Set(["skills.readUpdate", "skills.applyUpdate"]);

let owner: Person;
let bystander: Person;
let removed: Person;
let outsider: Person;

/** One of everything an endpoint can name. */
async function world() {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, bystander);
  await join(owner, workspaceId, removed);
  await owner.ask(api.people.remove, { workspaceId, userId: removed.id }, null);
  const { id: invitationId } = await invite(owner, workspaceId, newEmail());
  const page = await addPage(owner, workspaceId);
  const label = { id: randomUUID(), name: "Salaries" };
  await owner.ask(api.labels.create, { workspaceId }, label);
  await owner.ask(api.issues.create, { workspaceId }, { ...newIssue(), labelIds: [label.id] });
  const view = newView();
  await owner.ask(api.views.create, { workspaceId }, view);
  const project = newProject();
  await owner.ask(api.projects.create, { workspaceId }, project);
  const { id: objectiveId } = await owner.ask(api.objectives.create, { workspaceId }, newProject());
  const [company, contact] = [newCompany(), newContact()];
  await owner.ask(api.companies.create, { workspaceId }, company);
  await owner.ask(api.contacts.create, { workspaceId }, contact);
  // One of each kind to merge, with the same ID.
  const otherId = randomUUID();
  await owner.ask(api.companies.create, { workspaceId }, { ...newCompany(), id: otherId });
  await owner.ask(api.contacts.create, { workspaceId }, { ...newContact(), id: otherId });
  const both = { workspaceId, companyId: company.id, contactId: contact.id, otherId };
  const { state: companyState } = await owner.ask(api.companies.previewMerge, both, null);
  const { state: contactState } = await owner.ask(api.contacts.previewMerge, both, null);
  const { id: customersId } = await owner.upload(workspaceId, "customers.csv", "Name\nNorthstar");
  const { id: importId } = await owner.ask(
    api.salesImports.start,
    { workspaceId },
    { ...newImport(customersId), id: randomUUID() },
  );
  const { stages } = await owner.ask(api.deals.list, { workspaceId }, null);
  const deal = newDeal(company.id, stages[0]!.id);
  await owner.ask(api.deals.create, { workspaceId }, deal);
  const wonDeal = newDeal(company.id, stages[0]!.id);
  await owner.ask(api.deals.create, { workspaceId }, wonDeal);
  await owner.ask(
    api.deals.close,
    { workspaceId, dealId: wonDeal.id },
    {
      to: "won",
      id: randomUUID(),
      on: "2026-12-01",
      once: null,
      monthly: 100,
      startsOn: null,
      endsOn: "2027-12-31",
      project: { kind: "none" },
      followUps: [],
      customerFrom: null,
      saw: sawOf({ ...wonDeal, startsOn: null, endsOn: null, project: null }),
    },
  );
  const { id: activityId } = await owner.ask(
    api.salesActivity.log,
    { workspaceId },
    newCall(company.id),
  );
  const commentId = randomUUID();
  const comment = { id: commentId, parentId: null, body: "Paid?" };
  await owner.ask(api.issues.comment, { workspaceId, number: "1" }, comment);
  const roleId = randomUUID();
  await owner.ask(
    api.people.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", unrestricted: false, memberIds: [] },
  );
  const connectionId = await connectModels(owner, workspaceId);
  await owner.ask(api.models.setDefault, { workspaceId }, { connectionId, model: "works" });
  const { conversationId } = await askNew(owner, workspaceId, "Who?");
  const [agentId, publicAgentId] = [randomUUID(), randomUUID()];
  await owner.ask(
    api.agents.create,
    { workspaceId, agentId },
    { ...payroll, access: { kind: "private" } },
  );
  await owner.ask(
    api.agents.create,
    { workspaceId, agentId: publicAgentId },
    { ...payroll, access: { kind: "public", reads: [], edits: [] } },
  );
  const asked = randomUUID();
  await owner.ask(
    api.conversations.ask,
    { workspaceId, conversationId: asked },
    {
      agentId,
      shared: false,
      question: "Pay them",
      skills: [],
      files: [],
      model: { connectionId, model: "works" },
    },
  );
  const itsTool = { workspaceId, agentId, tool: "delegate" };
  await owner.ask(api.agentTools.set, itsTool, { rule: "ask", base: "on" });
  const [requestId, expiredId] = [randomUUID(), randomUUID()];
  // No worker runs here, and only an agent opens a card.
  const card = await unrestricted(async (tx) => {
    const run = await tx.run.findFirstOrThrow({ where: { workspaceId, conversationId: asked } });
    const data = {
      workspaceId,
      conversationId: asked,
      agentId,
      runId: run.id,
      step: 2,
      tool: "delegate",
      kind: "approval" as const,
      input: {},
      title: "Hand over a task",
      content: { kind: "fields", fields: [] },
    };
    await tx.request.create({ data: { ...data, id: requestId, call: 1, toolCallId: "call" } });
    return data;
  });
  const sharedThreadId = randomUUID();
  await owner.ask(
    api.conversations.ask,
    { workspaceId, conversationId: sharedThreadId },
    {
      agentId: publicAgentId,
      shared: true,
      question: "Who?",
      files: [],
      skills: [],
      model: { connectionId, model: "works" },
    },
  );
  const finishedId = randomUUID();
  const finished = { workspaceId, conversationId: finishedId };
  await owner.ask(api.conversations.ask, finished, {
    agentId: publicAgentId,
    shared: false,
    question: "Pay them",
    files: [],
    skills: [],
    model: { connectionId, model: "works" },
  });
  // No worker runs here.
  await unrestricted((tx) => tx.run.updateMany({ where: finished, data: { status: "complete" } }));
  const [skillId, learnedId, installedId] = [randomUUID(), randomUUID(), randomUUID()];
  await owner.ask(api.skills.create, { workspaceId, skillId }, teamReport);
  const learned = { ...report, name: "learned", audience: { kind: "mine" as const } };
  await owner.ask(api.skills.create, { workspaceId, skillId: learnedId }, learned);
  // As if an agent had saved the version that is there.
  const { run } = await owner.ask(api.conversations.read, { workspaceId, conversationId }, null);
  await unrestricted((tx) =>
    tx.event.createMany({
      data: {
        workspaceId,
        conversationId,
        runId: run.id,
        position: 2,
        kind: "learned",
        words: "",
        content: {
          name: learned.name,
          reason: "Asked",
          change: { of: "skill", skillId: learnedId, file: null, from: 1, to: 1, isNew: false },
        },
      },
    }),
  );
  await owner.ask(
    api.skills.install,
    { workspaceId },
    {
      from: { kind: "github", source: place, commit: firstCommit },
      audience: team,
      servers: [],
      skills: [{ id: installedId, base: null, path: "" }],
    },
  );
  await owner.ask(api.skills.check, { workspaceId, skillId: installedId }, { isAsked: true });
  await owner.ask(
    api.skills.install,
    { workspaceId },
    {
      from: { kind: "github", source: { ...place, repo: "plugin" }, commit: pluginCommit },
      audience: team,
      servers: [],
      skills: [{ id: randomUUID(), base: null, path: "skills/stamps" }],
    },
  );
  const [plugin] = await owner.ask(api.plugins.list, { workspaceId }, null);
  const pluginPart = plugin?.skills[0]?.id;
  if (!plugin || !pluginPart) {
    throw new Error("Missing plugin");
  }
  const call = { toolCallId: "call", toolName: "run_command", input: { command: "make" } };
  const step = {
    connectionId,
    model: "works",
    tokens: { input: 1, output: 1 },
    cost: null,
    milliseconds: 1,
    claim: 1,
    messages: [{ role: "assistant", content: [{ type: "tool-call", ...call }] }],
    instructions: 1,
    note: null,
    seen: 1,
  };
  // The computer it went to is gone.
  await unrestricted(async (tx) => {
    const place = { workspaceId, conversationId };
    const { id: runId } = await tx.run.findFirstOrThrow({ where: place });
    const detail = { computerId: randomUUID(), home: new Date().toISOString() };
    const sent = { step: 3, toolCallId: "call", detail };
    await tx.event.createMany({
      data: [
        { ...place, runId, position: 3, kind: "step", words: "", content: step },
        { ...place, runId, position: 4, kind: "sent", words: "", content: sent },
      ],
    });
  });
  const fieldId = randomUUID();
  await owner.ask(
    api.salesFields.changeSettings,
    { workspaceId },
    { change: "addField", id: fieldId, kind: "deal", name: "Pay", type: "number", choices: [] },
  );
  const serverId = randomUUID();
  await owner.ask(api.toolServers.add, { workspaceId, serverId }, mail);
  await owner.ask(
    api.toolServers.connect,
    { workspaceId, serverId },
    {
      owner: { kind: "me" },
      revision: null,
      requestId: randomUUID(),
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      label: "Mail",
      method: { kind: "discover", clientId: null },
    },
  );
  const [connected] = await owner.ask(api.toolServers.list, { workspaceId }, null);
  const grantRevision = connected?.accounts[0]?.revision;
  if (!grantRevision) {
    throw new Error("Missing grant");
  }
  const { id: fileId } = await owner.upload(workspaceId, "salaries.csv", "Jay,1");
  await owner.ask(api.computers.wake, { workspaceId, agentId }, null);
  const recordingId = randomUUID();
  await unrestricted((tx) =>
    tx.recording.create({
      data: {
        workspaceId,
        id: recordingId,
        conversationId,
        userId: owner.id,
        actions: [],
        problem: "model_failed",
      },
    }),
  );
  const routineId = randomUUID();
  const suggestionId = randomUUID();
  // Only an agent adds one, and no worker runs here.
  await unrestricted(async (tx) => {
    await tx.routine.create({
      data: {
        workspaceId,
        id: routineId,
        agentId,
        agentKind: "private",
        privateTo: owner.id,
        ownerId: owner.id,
        name: "Salaries",
        instruction: "Pay them",
        when: [FRIDAY],
        nextAt: new Date("2099-01-02T15:00:00.000Z"),
      },
    });
    await tx.routineSuggestion.create({
      data: {
        workspaceId,
        id: suggestionId,
        conversationId,
        content: {
          name: "Salaries",
          instruction: "Pay them",
          when: [FRIDAY],
          runsLeft: null,
          computer: null,
          alsoHear: [],
          isShared: false,
          answersHere: false,
        },
      },
    });
    // A card that the routine caused, and that its next run replaced.
    await tx.$executeRaw`
      UPDATE "event" SET "content" = "content" || jsonb_build_object('routineId', ${routineId}::text)
      WHERE "conversation_id" = ${asked}::uuid AND "position" = 1`;
    await tx.event.create({
      data: {
        workspaceId,
        conversationId: asked,
        runId: card.runId,
        position: card.step,
        kind: "step",
        words: "",
        content: step,
      },
    });
    const expired = { state: "expired" as const, decidedAt: new Date() };
    await tx.request.create({
      data: { ...card, ...expired, id: expiredId, call: 2, toolCallId: "expired" },
    });
  });
  const { review } = await owner.ask(api.threads.previewShare, finished, {
    agentId: publicAgentId,
  });
  const [allowed, asking] = [await askingComputer(), await askingComputer()];
  await owner.ask(api.devices.allow, { workspaceId }, { ...allowed, userId: owner.id });
  const waiting = await askNew(owner, workspaceId, "Pay them");
  // As a worker leaves it while its device is away.
  const waitingRun = await unrestricted(async (tx) => {
    const onDevice = { deviceId: allowed.requestId, harness: "scripted", model: "works" };
    await tx.conversation.update({
      where: { workspaceId_id: { workspaceId, id: waiting.conversationId } },
      data: { ...onDevice, connectionId: null },
    });
    const { id, claim } = await tx.run.findFirstOrThrow({ where: waiting });
    await tx.run.updateMany({ where: waiting, data: { jobId: null } });
    return { waitingRunId: id, waitingClaim: String(claim) };
  });
  return {
    waitingId: waiting.conversationId,
    ...waitingRun,
    finishedId,
    review,
    deviceId: allowed.requestId,
    askingId: asking.requestId,
    askingCode: asking.code,
    serverId,
    pluginId: plugin.id,
    pluginPart,
    grantRevision,
    workspaceId,
    userId: bystander.id,
    invitationId,
    pageId: page.id,
    roleId,
    revision: "1",
    connectionId,
    conversationId,
    agentThreadId: asked,
    taskId: randomUUID(),
    requestId,
    expiredId,
    tool: "delegate",
    position: "1",
    commandId: "3-1",
    agentId,
    publicAgentId,
    helperId: await helperOf(owner, workspaceId),
    sharedThreadId,
    skillId,
    installedId,
    fileId,
    recordingId,
    routineId,
    suggestionId,
    number: "1",
    labelId: label.id,
    viewId: view.id,
    projectId: project.id,
    objectiveId,
    companyId: company.id,
    contactId: contact.id,
    otherId,
    importId,
    customersId,
    companyState,
    contactState,
    dealId: deal.id,
    wonDealId: wonDeal.id,
    stageId: deal.stageId,
    fieldId,
    activityId,
    commentId,
  };
}
type World = Awaited<ReturnType<typeof world>>;

function inputFor(name: string, endpoint: Contract, made: World) {
  const { workspaceId, userId, connectionId, grantRevision, helperId, pluginPart } = made;
  const { publicAgentId, review, askingId, askingCode, waitingRunId, waitingClaim } = made;
  const input =
    endpoint.json === undefined
      ? null
      : inputs(
          workspaceId,
          userId,
          connectionId,
          grantRevision,
          helperId,
          pluginPart,
          publicAgentId,
          review,
          { requestId: askingId, code: askingCode },
          { runId: waitingRunId, claim: Number(waitingClaim) },
          [made.companyId, made.stageId],
          [made.customersId, made.companyState, made.contactState],
        ).get(name);
  if (input === undefined) {
    throw new Error("Add a valid input for " + name);
  }
  return input;
}

let shared: World;

/** An upload is the file itself. Every other request is JSON. */
const request = (visitor: Person, name: string, endpoint: Contract, params: World) =>
  name === "files.upload"
    ? visitor.tryUpload(params, "salaries.csv", "Jay,1")
    : visitor.call(endpoint, params, inputFor(name, endpoint, params));

beforeAll(async () => {
  [owner, bystander, removed, outsider] = await Promise.all([
    person("Owner"),
    person("Bystander"),
    person("Removed"),
    person("Outsider"),
  ]);
});

beforeAll(async () => {
  shared = await world();
});

describe("from outside", () => {
  it.each(inWorkspace)("%s tells nothing and changes nothing", async (name, endpoint) => {
    const { workspaceId } = shared;
    const watch = async () => ({
      stored: await stored(workspaceId),
      mail: mailTo(bystander.email).length,
    });
    const before = await watch();

    const answers = [];
    for (const [visitor, scope] of [
      [outsider, shared],
      [removed, shared],
      [removed, { ...shared, userId: removed.id }],
      [outsider, { ...shared, workspaceId: randomUUID() }],
      [owner, { ...shared, workspaceId: randomUUID() }],
      [outsider, { ...shared, workspaceId: "not-an-id" }],
    ] as const) {
      const response = await request(visitor, name, endpoint, scope);
      answers.push({
        status: response.status,
        headers: [...response.headers],
        body: await response.text(),
      });
    }
    const [status, body] = problem(404, "not_found");
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
    expect(answers[0]).toMatchObject({ status, body });
    await expect(watch()).resolves.toEqual(before);
  });
});

// Proves that the refusals above came from the gate and not from what the request says.
describe.concurrent("from inside", () => {
  // The screen is no JSON, and it needs a computer that is awake. desktop.db.test.ts opens it.
  it.each(inWorkspace.filter(([name]) => name !== "desktops.watch"))(
    "%s succeeds",
    async (name, endpoint) => {
      // A change can take away what the next request needs.
      const made = endpoint.method === "GET" ? shared : await world();
      const params = {
        ...made,
        // Only a public agent has roles, and only a private one is shared with people.
        ...(name === "agents.setRoles" && { agentId: made.publicAgentId }),
        // Only a shared thread has people who could own it.
        ...(name === "threads.listPeople" && { conversationId: made.sharedThreadId }),
        // Only a finished Only me thread can be shared.
        ...((name === "threads.share" || name === "threads.previewShare") && {
          conversationId: made.finishedId,
        }),
        ...(name === "threads.continueOnCompany" && { conversationId: made.waitingId }),
        // Only a card that expired leaves this open.
        ...(name === "requests.allowInRoutine" && { requestId: made.expiredId }),
        ...(name === "learning.undoLesson" && { position: "2" }),
        // The computer that is awake belongs to this agent.
        ...(endpoint.path.includes(":conversationId/computer") && {
          conversationId: made.agentThreadId,
        }),
        // Only a won deal can be renewed.
        ...(name === "deals.startRenewal" && { dealId: made.wonDealId }),
        // Only a skill from GitHub has updates.
        ...(FROM_GITHUB.has(name) && { skillId: made.installedId }),
      };
      const response = await request(owner, name, endpoint, params);
      expect(response.status).toBe(200);
      // A stream would go on.
      await response.body?.cancel();
    },
  );
});

const anyParams = {
  serverId: randomUUID(),
  pluginId: randomUUID(),
  workspaceId: randomUUID(),
  userId: randomUUID(),
  invitationId: randomUUID(),
  pageId: randomUUID(),
  roleId: randomUUID(),
  revision: "1",
  connectionId: randomUUID(),
  conversationId: randomUUID(),
  taskId: randomUUID(),
  requestId: randomUUID(),
  tool: "delegate",
  position: "1",
  commandId: "3-1",
  agentId: randomUUID(),
  skillId: randomUUID(),
  fileId: randomUUID(),
  recordingId: randomUUID(),
  routineId: randomUUID(),
  suggestionId: randomUUID(),
  number: "1",
  labelId: randomUUID(),
  viewId: randomUUID(),
  projectId: randomUUID(),
  objectiveId: randomUUID(),
  companyId: randomUUID(),
  contactId: randomUUID(),
  otherId: randomUUID(),
  importId: randomUUID(),
  dealId: randomUUID(),
  wonDealId: randomUUID(),
  stageId: randomUUID(),
  fieldId: randomUUID(),
  activityId: randomUUID(),
  commentId: randomUUID(),
  deviceId: randomUUID(),
};

describe("signed out", () => {
  it.each(contracts.filter(([name]) => !OPEN.has(name)))(
    "%s asks to sign in",
    async (_, endpoint) => {
      const response = await browser().call(endpoint, anyParams, null);
      expect([response.status, await response.text()]).toEqual(problem(401, "unauthenticated"));
    },
  );
});

const pathOf = (endpoint: Contract) =>
  endpoint.path.replaceAll(/:(\w+)/gu, (_, name: keyof typeof anyParams) => anyParams[name]);

describe("another site", () => {
  it.each(contracts.filter(([name, { method }]) => method !== "GET" && !OPEN.has(name)))(
    "cannot use a visitor's session for %s",
    async (_, endpoint) => {
      const response = await owner.send(endpoint.method, pathOf(endpoint), null, {
        origin: "http://other.runhall.test",
      });
      expect([response.status, await response.text()]).toEqual(problem(403, "forbidden"));
    },
  );
});

describe("two workspaces", () => {
  it("keep the same name and the same invited address apart", async () => {
    const email = newEmail();
    const [first, second] = [await found(owner), await found(outsider)];
    await invite(owner, first, email, "admin");
    const other = await invite(outsider, second, email, "member");
    await owner.ask(
      api.people.revokeInvitation,
      {
        workspaceId: first,
        invitationId: (await owner.ask(api.people.list, { workspaceId: first }, null))
          .invitations[0]!.id,
      },
      null,
    );
    const people = await outsider.ask(api.people.list, { workspaceId: second }, null);
    expect(people.invitations).toEqual([other]);
    const crossed = await owner.call(
      api.people.revokeInvitation,
      { workspaceId: first, invitationId: other.id },
      null,
    );
    expect(crossed.status).toBe(404);
  });

  it("never reveal a person's memberships elsewhere", async () => {
    const [shared, elsewhere] = [await found(owner, "Forma"), await found(bystander, "Juniper")];
    await join(owner, shared, bystander, "admin");
    const seen = JSON.stringify([
      await owner.ask(api.people.list, { workspaceId: shared }, null),
      await owner.ask(api.workspaces.read, { workspaceId: shared }, null),
      await owner.ask(api.accounts.me, {}, null),
    ]);
    expect(seen).not.toContain(elsewhere);
    expect(seen).not.toContain("Juniper");
    const { workspaces } = await bystander.ask(api.accounts.me, {}, null);
    expect(workspaces).toContainEqual({
      id: shared,
      name: "Forma",
      role: "admin",
    });
    expect(workspaces).toContainEqual({
      id: elsewhere,
      name: "Juniper",
      role: "owner",
    });
  });
});

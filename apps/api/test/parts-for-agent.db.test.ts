import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { Audience, PickedModel, Plugin, ToolOwner } from "@company/shared";
import { beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import {
  askNew,
  found,
  join,
  modelServer,
  outcome,
  person,
  pickModel,
  problem,
  read,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { changing, creating, doing, lessonsIn, loading, skillsNamed } from "./learning-harness.ts";
import {
  addAgent,
  addSkill,
  edit,
  installFrom,
  listOf,
  pluginFiles,
  requestsOf,
  unique,
  upload,
  written,
} from "./skill-harness.ts";

const team: Audience = { kind: "team" };
const mine: Audience = { kind: "mine" };
const me = { kind: "me" } as const;
const only = (agentId: string): Audience => ({ kind: "agent", agentId });
const forbidden = problem(403, "forbidden");
let mira: Person;
let ana: Person;
let sam: Person;
let jay: Person;
let workspaceId: string;
let teammate: PickedModel;
let learner: PickedModel;

beforeAll(async () => {
  [mira, ana, sam, jay] = await Promise.all([
    person("Mira"),
    person("Ana"),
    person("Sam"),
    person("Jay"),
  ]);
  await work();
});

/** Mira owns the workspace, Ana is an admin, and Sam and Jay are members. */
beforeEach(async () => {
  workspaceId = await found(mira);
  for (const one of [ana, sam, jay]) {
    await join(mira, workspaceId, one);
  }
  await mira.ask(endpoints.changeRole, { workspaceId, userId: ana.id }, { role: "admin" });
  learner = await pickModel(mira, workspaceId, "learner");
  teammate = await pickModel(mira, workspaceId, "teammate");
});

const make = (by: Person, name: string, kind: "private" | "public" = "private", model = teammate) =>
  addAgent(by, workspaceId, model, [], kind, name);

/** A public agent of Mira. Sam holds the role that edits it, and everyone else uses it. */
async function makeDesk(model = teammate) {
  const [agentId, roleId] = [await make(mira, "Desk", "public", model), randomUUID()];
  await mira.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", memberIds: [sam.id], unrestricted: false },
  );
  await mira.ask(
    endpoints.setAgentRoles,
    { workspaceId, agentId },
    { reads: [], edits: [roleId], base: { reads: [], edits: [] } },
  );
  return agentId;
}

const load = (name: string) => ({ name: "load_skill", input: { name } });
const find = (query: string) => ({ name: "find_skills", input: { query } });
const calls = (...them: Array<{ name: string; input: object }>) => `Calls: ${JSON.stringify(them)}`;

/** What the agent was told, by its tools too, and the skills it began with. */
async function tell(
  by: Person,
  agentId: string,
  text: string,
  { shared = false, skills = [] as Array<string> } = {},
) {
  const tag = unique();
  const target = { workspaceId, conversationId: randomUUID() };
  const input = { agentId, shared, question: `${text}\n${tag}`, files: [], skills };
  await by.ask(endpoints.ask, target, input);
  const { events } = await untilRun(by, target, "complete");
  return { events, list: listOf(tag)[0] ?? "", sent: JSON.stringify(requestsOf(tag)) };
}

const all = (by: Person) => by.ask(endpoints.skills, { workspaceId }, null);
const idsOf = async (by: Person) => (await all(by)).map(({ id }) => id);
const plugins = (by: Person) => by.ask(endpoints.plugins, { workspaceId }, null);
const pluginOf = async (by: Person, agentId: string | null) => {
  const found = (await plugins(by)).find((it) => (it.owner?.id ?? null) === agentId);
  if (!found) {
    throw new Error("Expected a plugin");
  }
  return found;
};
const remove = (by: Person, { id, skills, servers }: Plugin) =>
  by.call(
    endpoints.removePlugin,
    { workspaceId, pluginId: id },
    {
      parts: [...skills.filter(({ isArchived }) => !isArchived), ...servers].map((part) => part.id),
    },
  );

const serverOf = ({ servers }: Plugin) => servers[0]?.id ?? "";
const signIn = (by: Person, serverId: string, owner: ToolOwner, key: string) =>
  by.ask(
    endpoints.connectAccount,
    { workspaceId, serverId },
    {
      owner,
      revision: null,
      label: key,
      requestId: randomUUID(),
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      method: { kind: "key", key },
    },
  );

it("is loaded and found by its agent, and by no other agent of the same person", async () => {
  const [payroll, cleo] = [await make(sam, "Payroll"), await make(sam, "Cleo")];
  const name = unique();
  const target = await addSkill(sam, workspaceId, name, {
    audience: only(payroll),
    body: "Secret method",
  });
  const own = await tell(sam, payroll, calls(load(name), find(name)));
  expect(own.list).toContain(`- ${name}: `);
  expect(own.sent).toContain("Secret method");

  // There has to be some skill, or else the agent has no tool to look for one.
  await addSkill(mira, workspaceId, unique());
  const other = await tell(sam, cleo, calls(load(name), find(name)));
  expect(other.list).not.toContain(name);
  expect(other.sent).toContain("There is no skill named " + name);
  expect(other.sent).not.toContain("Writes the " + name);
  expect(other.sent).not.toContain("Secret method");

  // With / in the chat, by its ID.
  const { skillId } = target;
  expect((await tell(sam, payroll, "/" + name, { skills: [skillId] })).sent).toContain(
    "Secret method",
  );
  const gone = problem(409, "skill_gone");
  const started = {
    agentId: cleo,
    shared: false,
    question: "/" + name,
    files: [],
    skills: [skillId],
  };
  const thread = { workspaceId, conversationId: randomUUID() };
  expect(await outcome(sam.call(endpoints.ask, thread, started))).toEqual(gone);
  const switched = sam.call(endpoints.switchSkill, { ...target, agentId: cleo }, { isOn: true });
  expect(await outcome(switched)).toEqual(gone);
  expect(await outcome(sam.call(endpoints.setSkillForAll, target, { forAll: true }))).toEqual(
    problem(400, "invalid"),
  );

  // Also when a version names it, however that came about.
  await unrestricted((tx) =>
    tx.agentVersion.updateMany({
      where: { workspaceId, agentId: cleo },
      data: { skillIds: [skillId] },
    }),
  );
  const named = await tell(sam, cleo, calls(load(name)));
  expect(named.list).not.toContain(name);
  expect(named.sent).not.toContain("Secret method");
});

it("stays with its agent when another one hands over a task", async () => {
  const [payroll, cleo] = [await make(sam, "Payroll"), await make(sam, "Cleo")];
  const [ofPayroll, ofCleo] = [unique(), unique()];
  await addSkill(sam, workspaceId, ofPayroll, { audience: only(payroll), body: "Pay method" });
  await addSkill(sam, workspaceId, ofCleo, { audience: only(cleo), body: "Letter method" });
  const tag = unique();
  const task = `Figures ${tag}. ${calls(load(ofPayroll), load(ofCleo))}`;
  const handOver = {
    name: "delegate",
    input: { tasks: [{ agentId: payroll, title: "Pay", task }] },
  };
  const target = await askNew(sam, workspaceId, calls(handOver), cleo);
  const child = await vi.waitFor(
    async () => {
      const { tasks, events, run } = await read(sam, target);
      expect(events.map(({ kind }) => kind)).toContain("results");
      expect(run.status).toBe("complete");
      return { workspaceId, conversationId: tasks[0]?.conversationId ?? "" };
    },
    { timeout: 15_000, interval: 100 },
  );
  const said = JSON.stringify((await read(sam, child)).events);
  expect(said).toContain("Pay method");
  expect(said).not.toContain("Letter method");
  const lists = listOf(tag).filter((list) => list.includes(ofPayroll));
  expect(lists).not.toHaveLength(0);
  expect(lists.join("")).not.toContain(ofCleo);
});

it("shares its name with skills of the team, of a person and of another agent", async () => {
  const [payroll, cleo, desk] = [
    await make(sam, "Payroll"),
    await make(sam, "Cleo"),
    await makeDesk(),
  ];
  const name = unique();
  await addSkill(sam, workspaceId, name, { audience: only(payroll), body: "Payroll method" });
  await addSkill(sam, workspaceId, name, { audience: mine, body: "Mine method" });
  expect((await tell(sam, payroll, calls(load(name)))).sent).toContain("Payroll method");
  expect((await tell(sam, cleo, calls(load(name)))).sent).toContain("Mine method");
  const twin = await addSkill(mira, workspaceId, name, { body: "Team method" });
  await addSkill(sam, workspaceId, name, { audience: only(desk), body: "Desk method" });
  expect((await tell(jay, desk, calls(load(name)))).sent).toContain("Desk method");
  expect(await skillsNamed(workspaceId, name)).toHaveLength(4);

  const again = { ...written(name), files: [], audience: only(payroll) };
  const target = { workspaceId, skillId: randomUUID() };
  const exists = problem(409, "skill_exists");
  expect(await outcome(sam.call(endpoints.createSkill, target, again))).toEqual(exists);
  const copy = { id: randomUUID(), version: 1, name, audience: only(desk) };
  expect(await outcome(sam.call(endpoints.copySkill, twin, copy))).toEqual(exists);
});

it("is changed by whoever can edit its agent, and only read by whoever uses it", async () => {
  const desk = await makeDesk();
  const name = unique();
  const target = await addSkill(sam, workspaceId, name, { audience: only(desk) });
  await edit(sam, target, "By Sam");
  const from = upload(pluginFiles("office", { [unique()]: "Go" }, ["Mail"]));
  await installFrom(sam, workspaceId, from, { audience: only(desk) });
  const plugin = await pluginOf(jay, desk);

  await expect(jay.ask(endpoints.skill, target, null)).resolves.toMatchObject({
    canEdit: false,
    owner: { id: desk },
    maker: null,
  });
  await expect(sam.ask(endpoints.skill, target, null)).resolves.toMatchObject({ canEdit: true });
  const before = await stored(workspaceId);
  const input = { ...written(name), body: "By Jay" };
  const spare = upload(pluginFiles("spare", { [unique()]: "Go" }, ["Letters"]));
  const attempts = [
    () => edit(jay, target, "By Jay"),
    () => jay.ask(endpoints.restoreSkill, { ...target, number: "1" }, { base: 2 }),
    () => jay.ask(endpoints.archiveSkill, target, null),
    () => jay.ask(endpoints.makeTeamSkill, target, null),
    () => addSkill(jay, workspaceId, unique(), { audience: only(desk) }),
    () =>
      jay.ask(endpoints.copySkill, target, {
        id: randomUUID(),
        version: 1,
        name: unique(),
        audience: only(desk),
      }),
    () => installFrom(jay, workspaceId, spare, { audience: only(desk) }),
    () => installFrom(jay, workspaceId, spare, { audience: only(desk), only: ["Letters"] }),
    () => installFrom(jay, workspaceId, from, { audience: only(desk) }),
    () => jay.ask(endpoints.createSkill, target, { ...input, files: [], audience: only(desk) }),
  ];
  for (const attempt of attempts) {
    await expect(attempt()).rejects.toThrow(/forbidden|already_created/u);
  }
  expect(await outcome(remove(jay, plugin))).toEqual(forbidden);
  expect(await stored(workspaceId)).toEqual(before);
  await sam.ask(endpoints.archiveSkill, target, null);
  const archived = await stored(workspaceId);
  expect(await outcome(jay.call(endpoints.unarchiveSkill, target, null))).toEqual(forbidden);
  expect(await stored(workspaceId)).toEqual(archived);

  // Someone who does not see a private agent learns nothing about what it has.
  const payroll = await make(sam, "Payroll");
  const hidden = await addSkill(sam, workspaceId, unique(), { audience: only(payroll) });
  expect(await idsOf(jay)).not.toContain(hidden.skillId);
  expect((await jay.call(endpoints.skill, hidden, null)).status).toBe(404);
  await expect(addSkill(jay, workspaceId, unique(), { audience: only(payroll) })).rejects.toThrow(
    "forbidden",
  );
  // The owner of the workspace and an admin edit every agent.
  for (const by of [mira, ana]) {
    await edit(by, hidden, "By " + by.id);
    await addSkill(by, workspaceId, unique(), { audience: only(payroll) });
  }
});

it.each(["private", "public"] as const)(
  "brings a skill and a server that only its %s agent uses",
  async (kind) => {
    const cleo = await make(sam, "Cleo");
    const agentId = kind === "public" ? await makeDesk() : await make(sam, "Payroll");
    const skill = unique();
    const from = upload(pluginFiles("payslips", { [skill]: "Pay method" }, ["Payslips"]));
    await installFrom(sam, workspaceId, from, { audience: only(agentId) });
    const plugin = await pluginOf(sam, agentId);
    expect(plugin.owner).toMatchObject({ id: agentId });
    const serverId = serverOf(plugin);
    await signIn(sam, serverId, kind === "public" ? { kind: "agent", agentId } : me, "pay-key");

    const servers = (id: string) =>
      sam.ask(endpoints.agentServers, { workspaceId, agentId: id }, null);
    const tools = ((await servers(agentId))[0]?.accounts[0]?.tools ?? [])
      .filter(({ name }) => name === "read")
      .map(({ name, fingerprint }) => ({ name, fingerprint, serverId }));
    expect(tools).toHaveLength(1);
    const { newest } = await sam.ask(endpoints.agent, { workspaceId, agentId }, null);
    const chosen = { base: newest.number, tools };
    await sam.ask(endpoints.setAgentTools, { workspaceId, agentId }, chosen);

    modelServer.mail.reset();
    const both = calls(load(skill), {
      name: aliasOf(serverId, "read"),
      input: { subject: "Payslip" },
    });
    expect((await tell(sam, agentId, both)).sent).toContain("Pay method");
    expect(modelServer.mail.calls).toEqual([{ name: "read", account: "pay-key" }]);

    expect(await servers(cleo)).toEqual([]);
    expect((await tell(sam, cleo, both)).sent).not.toContain("Pay method");
    expect(modelServer.mail.calls).toHaveLength(1);
  },
);

it("saves nothing of a plugin that fails half way", async () => {
  const desk = await makeDesk();
  const [skill, taken] = [unique(), unique()];
  await addSkill(sam, workspaceId, taken, { audience: only(desk) });
  const before = await stored(workspaceId);
  const files = pluginFiles("office", { [skill]: "Go", [taken]: "Go" }, ["Mail"]);
  await expect(
    installFrom(sam, workspaceId, upload(files), { audience: only(desk) }),
  ).rejects.toThrow("skill_exists");
  expect(await stored(workspaceId)).toEqual(before);
});

it("stands for every agent and for two agents at once, and changes for one only", async () => {
  const [payroll, desk] = [await make(sam, "Payroll"), await makeDesk()];
  const skill = unique();
  const version = (text: string) => upload(pluginFiles("office", { [skill]: text }, ["Mail"]));
  await installFrom(mira, workspaceId, version("First"));
  for (const agentId of [payroll, desk]) {
    await installFrom(sam, workspaceId, version("First"), { audience: only(agentId) });
  }
  const parts = await Promise.all([null, payroll, desk].map((id) => pluginOf(sam, id)));
  expect(new Set(parts.map(({ id }) => id)).size).toBe(3);
  expect(new Set(parts.flatMap(({ skills }) => skills.map(({ id }) => id))).size).toBe(3);
  expect(new Set(parts.flatMap(({ servers }) => servers.map(({ id }) => id))).size).toBe(3);
  expect(parts.map(({ agents }) => agents.map(({ id }) => id))).toEqual([[], [payroll], [desk]]);
  const [everyones, ofPayroll, ofDesk] = parts.map(serverOf);
  await signIn(sam, everyones ?? "", me, "sam-key");
  await signIn(sam, ofPayroll ?? "", me, "sam-key");
  await signIn(sam, ofDesk ?? "", { kind: "agent", agentId: desk }, "desk-key");

  const shown = await sam.ask(endpoints.previewSkills, { workspaceId }, version("Second"));
  const audiences = [team, only(payroll), only(desk)];
  for (const found of [
    shown.plugin?.installed,
    shown.skills[0]?.installed,
    shown.servers[0]?.installed,
  ]) {
    expect(found).toHaveLength(3);
    expect(found?.map(({ audience }) => audience)).toEqual(expect.arrayContaining(audiences));
  }
  await installFrom(sam, workspaceId, version("Second"), { audience: only(payroll) });
  const versions = async () =>
    (await stored(workspaceId)).skills
      .filter(({ name }) => name === skill)
      .map(({ agentId, version, archivedAt }) => [agentId, version, archivedAt !== null]);
  expect(await versions()).toEqual(
    expect.arrayContaining([
      [null, 1, false],
      [payroll, 2, false],
      [desk, 1, false],
    ]),
  );
  expect((await tell(sam, payroll, calls(load(skill)))).sent).toContain("Second");
  expect((await tell(jay, desk, calls(load(skill)))).sent).toContain("First");

  expect((await remove(sam, await pluginOf(sam, payroll))).status).toBe(200);
  expect(await versions()).toEqual(
    expect.arrayContaining([
      [null, 1, false],
      [payroll, 2, true],
      [desk, 1, false],
    ]),
  );
  const left = await stored(workspaceId);
  expect(new Set(left.servers.map(({ agentId }) => agentId))).toEqual(new Set([null, desk]));
  const accounts = () => unrestricted((tx) => tx.connection.count({ where: { workspaceId } }));
  expect(await accounts()).toBe(2);
  // It is the team's that counts for Payroll again.
  expect((await tell(sam, payroll, calls(load(skill)))).sent).toContain("First");
  expect((await remove(sam, await pluginOf(sam, desk))).status).toBe(200);
  expect(await plugins(sam)).toMatchObject([{ owner: null, skills: [{ name: skill }] }]);
  expect(await accounts()).toBe(1);
});

it("is not changed by its agent, which keeps what it learns apart", async () => {
  const [payroll, cleo] = [
    await make(sam, "Payroll", "private", learner),
    await make(sam, "Cleo", "private", learner),
  ];
  const [added, learned] = [unique(), unique()];
  await addSkill(sam, workspaceId, added, { audience: only(payroll), body: "Pay by date." });
  const change = doing(changing(added, "date", "amount"));
  const before = await stored(workspaceId);
  const own = await tell(sam, payroll, change);
  expect(own.sent).toContain("only people who can edit you change it");
  const other = await tell(sam, cleo, change);
  expect(other.sent).toContain("There is no skill named " + added);
  expect(other.sent).not.toContain("Pay by date.");
  expect((await stored(workspaceId)).skills).toEqual(before.skills);

  // What a private agent learns is Mine of its person, so it counts for Cleo too.
  const { events } = await tell(sam, payroll, doing(creating(learned, "Sort the letters.")));
  expect(lessonsIn(events)).toMatchObject([{ name: learned }]);
  expect(await skillsNamed(workspaceId, learned)).toMatchObject([
    { userId: sam.id, agentId: null },
  ]);
  const loaded = await tell(sam, cleo, doing(loading(learned)));
  expect(loaded.sent).toContain("Sort the letters.");
});

it("of a public agent is changed by its users only if the agent learned it", async () => {
  const desk = await makeDesk(learner);
  const [added, learned] = [unique(), unique()];
  const target = await addSkill(sam, workspaceId, added, {
    audience: only(desk),
    body: "Pay by date.",
  });
  const { sent } = await tell(jay, desk, doing(changing(added, "date", "amount")), {
    shared: true,
  });
  expect(sent).toContain("only people who can edit you change it");
  expect((await sam.ask(endpoints.skill, target, null)).version).toBe(1);

  await tell(jay, desk, doing(creating(learned, "Sort the letters.")), { shared: true });
  const [row] = await skillsNamed(workspaceId, learned);
  const own = { workspaceId, skillId: row?.id ?? "" };
  await expect(jay.ask(endpoints.skill, own, null)).resolves.toMatchObject({
    canEdit: true,
    maker: desk,
  });
  expect((await edit(jay, own, "Sort them by date.")).version).toBe(2);
});

it("goes with its agent, and stays with it when sharing stops", async () => {
  const payroll = await make(sam, "Payroll");
  const target = { workspaceId, agentId: payroll };
  const [skill, ours] = [unique(), unique()];
  const from = upload(pluginFiles("office", { [skill]: "Pay method" }, ["Mail"]));
  await installFrom(sam, workspaceId, from, { audience: only(payroll) });
  await installFrom(mira, workspaceId, upload(pluginFiles("office", { [ours]: "Go" })));

  await sam.ask(endpoints.shareAgent, target, { userIds: [jay.id] });
  expect((await plugins(jay)).map(({ owner }) => owner?.id)).toContain(payroll);
  expect((await tell(jay, payroll, calls(load(skill)))).sent).toContain("Pay method");
  await sam.ask(endpoints.stopSharingAgent, { ...target, userId: jay.id }, null);
  expect((await plugins(jay)).map(({ owner }) => owner)).toEqual([null]);
  expect((await all(jay)).map(({ name }) => name)).toEqual([ours]);
  expect((await tell(sam, payroll, calls(load(skill)))).sent).toContain("Pay method");

  // A public copy starts without it.
  const { skills } = await pluginOf(sam, payroll);
  const copy = {
    name: "Payroll for all",
    face: "🧮",
    instructions: "Help.",
    model: teammate,
    skillIds: [skills[0]?.id ?? ""],
    access: { kind: "public" as const, reads: [], edits: [] },
  };
  const made = { workspaceId, agentId: randomUUID() };
  expect(await outcome(sam.call(endpoints.createAgent, made, copy))).toEqual(
    problem(409, "skill_gone"),
  );

  await sam.ask(endpoints.deleteAgent, target, null);
  const left = await stored(workspaceId);
  expect(left.skills.map(({ name }) => name)).toEqual([ours]);
  expect(left.plugins.map(({ agentId }) => agentId)).toEqual([null]);
  expect(left.servers).toEqual([]);
});

it("becomes a team skill for good, and stays on for its agent", async () => {
  const [payroll, cleo] = [await make(sam, "Payroll"), await make(sam, "Cleo")];
  const name = unique();
  await installFrom(sam, workspaceId, upload(pluginFiles("office", { [name]: "Pay method" })), {
    audience: only(payroll),
  });
  const { skills } = await pluginOf(sam, payroll);
  const target = { workspaceId, skillId: skills[0]?.id ?? "" };
  await expect(sam.ask(endpoints.makeTeamSkill, target, null)).resolves.toMatchObject({
    owner: null,
    isMine: false,
    plugin: null,
    agents: [{ id: payroll }],
  });
  expect(await plugins(sam)).toEqual([]);
  expect((await tell(sam, payroll, "Hello")).list).toContain(`- ${name}: `);
  const other = await tell(sam, cleo, calls(load(name)));
  expect(other.list).not.toContain(name);
  expect(other.sent).toContain("Pay method");
});

it("keeps a run going that began with it, also when the plugin is removed meanwhile", async () => {
  const model = await pickModel(mira, workspaceId, "skilled");
  const payroll = await make(sam, "Payroll", "private", model);
  const name = unique();
  await installFrom(
    sam,
    workspaceId,
    upload(pluginFiles("office", { [name]: "Say “Pay method”." })),
    { audience: only(payroll) },
  );
  const question = `slowly load ${name} for ${unique()}`;
  const target: Target = await askNew(sam, workspaceId, question, payroll);
  await expect.poll(() => requestsOf(question).length, { timeout: 10_000 }).toBeGreaterThan(0);
  expect((await remove(sam, await pluginOf(sam, payroll))).status).toBe(200);
  const { events } = await untilRun(sam, target, "complete");
  expect(JSON.stringify(events.at(-1))).toContain("Pay method");
  expect((await tell(sam, payroll, `load ${name}`)).sent).not.toContain("Pay method");
});

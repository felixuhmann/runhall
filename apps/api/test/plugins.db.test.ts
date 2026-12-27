import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { InstallSkillsInput, PickedModel, Plugin, PreviewSkillsInput } from "@company/shared";
import { beforeAll, expect, it } from "vite-plus/test";
import { gitHub, outcome, problem } from "./harness.ts";
import type { Person } from "./harness.ts";
import {
  addAgent,
  addSkill,
  edit,
  listed,
  pluginFiles,
  skillTeam,
  unique,
  upload,
} from "./skill-harness.ts";

let mira: Person;
let jay: Person;
let workspaceId: string;
let model: PickedModel;

beforeAll(async () => {
  ({ mira, jay, workspaceId, model } = await skillTeam());
});

const link = (path: string) => ({ kind: "github" as const, link: "https://github.com/" + path });

const preview = (from: PreviewSkillsInput, person = mira) =>
  person.ask(endpoints.previewSkills, { workspaceId }, from);
/** Installs what the preview shows: every part, or only the named ones. */
async function add(
  from: PreviewSkillsInput,
  { person = mira, isMine = false, only }: Partial<Options> = {},
) {
  const shown = await preview(from, person);
  const wanted = (name: string) => !only || only.includes(name);
  const input: InstallSkillsInput = {
    from:
      from.kind === "upload"
        ? from
        : { kind: "github", source: shown.gitHub!.source, commit: shown.gitHub!.commit },
    isMine,
    skills: shown.skills
      .filter(({ skill }) => skill && wanted(skill.name))
      .map(({ path, installed }) => {
        const known = installed.find((it) => it.isMine === isMine);
        return { path, id: known?.id ?? randomUUID(), base: known?.version ?? null };
      }),
    servers: shown.servers
      .filter(({ name }) => wanted(name))
      .map(({ name, previous }) => ({ name, base: previous })),
  };
  return person.ask(endpoints.installSkills, { workspaceId }, input);
}
interface Options {
  person: Person;
  isMine: boolean;
  only: Array<string>;
}

const all = (person = mira) => person.ask(endpoints.plugins, { workspaceId }, null);
const named = async (name: string, person = mira) =>
  (await all(person)).filter((plugin) => plugin.name === name);
const one = async (name: string, person = mira) => {
  const [plugin, ...more] = await named(name, person);
  if (!plugin || more.length) {
    throw new Error("Expected one plugin of this name");
  }
  return plugin;
};
/** The parts that someone loses with it. */
const partsOf = ({ skills, servers }: Plugin) =>
  [...skills.filter(({ isArchived }) => !isArchived), ...servers].map(({ id }) => id);
const remove = (plugin: Plugin, person = mira) =>
  person.call(
    endpoints.removePlugin,
    { workspaceId, pluginId: plugin.id },
    { parts: partsOf(plugin) },
  );
const names = (parts: Array<{ name: string }>) => parts.map(({ name }) => name);
const serversNow = async () => names(await mira.ask(endpoints.mcpServers, { workspaceId }, null));

it("adds a plugin from GitHub with its parts, and takes all of them away together", async () => {
  const [plugin, skill, server] = [unique(), unique(), unique()];
  gitHub.push("acme/" + plugin, pluginFiles(plugin, { [skill]: "Go" }, [server]));
  const [made] = await add(link("acme/" + plugin));
  const found = await one(plugin, jay);
  expect(found).toMatchObject({
    isMine: false,
    source: { kind: "github", owner: "acme", repo: plugin, ref: "HEAD", path: "" },
    skills: [{ id: made?.id, name: skill, isArchived: false }],
    servers: [{ name: server }],
    agents: [],
  });
  expect(made?.plugin).toEqual({ id: found.id, name: plugin });
  const serverId = found.servers[0]!.id;
  const agentId = await addAgent(mira, workspaceId, model, [made!.id]);
  await jay.ask(
    endpoints.connectAccount,
    { workspaceId, serverId },
    {
      owner: { kind: "me" },
      revision: null,
      requestId: randomUUID(),
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      label: "Jay",
      method: { kind: "discover", clientId: null },
    },
  );
  expect((await one(plugin)).agents).toMatchObject([{ id: agentId }]);
  expect((await one(plugin, jay)).agents).toEqual([]);

  await expect(outcome(remove(found, jay))).resolves.toEqual(problem(403, "forbidden"));
  expect(await one(plugin)).toMatchObject({ skills: [{ isArchived: false }] });
  for (let attempt = 0; attempt < 2; attempt++) {
    expect((await remove(found)).status).toBe(200);
  }
  expect(await named(plugin)).toEqual([]);
  expect(await listed(mira, workspaceId)).not.toContain(skill);
  expect(await serversNow()).not.toContain(server);
  const kept = await mira.ask(endpoints.skill, { workspaceId, skillId: made!.id }, null);
  expect(kept).toMatchObject({ isArchived: true, plugin: null });
});

it("names the agents that use a tool of its servers", async () => {
  const [plugin, server] = [unique(), unique()];
  await add(upload(pluginFiles(plugin, {}, [server])));
  const serverId = (await one(plugin)).servers[0]!.id;
  const agentId = await addAgent(mira, workspaceId, model, [], "public", "Post");
  await mira.ask(
    endpoints.connectAccount,
    { workspaceId, serverId },
    {
      owner: { kind: "agent", agentId },
      revision: null,
      requestId: randomUUID(),
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      label: "Post",
      method: { kind: "discover", clientId: null },
    },
  );
  expect((await one(plugin)).agents).toEqual([]);
  const own = await mira.ask(endpoints.agentServers, { workspaceId, agentId }, null);
  const account = own.find(({ id }) => id === serverId)?.accounts[0];
  const tools = account!.tools.slice(0, 1).map((tool) => ({ ...tool, serverId }));
  expect(tools).toHaveLength(1);
  await mira.ask(endpoints.setAgentTools, { workspaceId, agentId }, { base: 1, tools });
  expect((await one(plugin, jay)).agents).toMatchObject([{ id: agentId, name: "Post" }]);
});

it("is the same plugin when it is added again, also from another place", async () => {
  const [plugin, skill, server] = [unique(), unique(), unique()];
  const first = pluginFiles(plugin, { [skill]: "One" }, [server]);
  for (const [owner, version] of [
    ["acme", first],
    ["fork", pluginFiles(plugin, { [skill]: "Two" }, [server])],
  ] as const) {
    gitHub.push(owner + "/" + plugin, version);
  }
  await add(link("acme/" + plugin));
  const before = await one(plugin);
  await add(link("acme/" + plugin));
  expect(await one(plugin)).toEqual(before);

  const fork = await preview(link("fork/" + plugin));
  expect(fork.plugin?.installed).toEqual([{ isMine: false, source: before.source }]);
  expect(fork.skills[0]?.installed).toMatchObject([{ state: "changed" }]);
  await add(link("fork/" + plugin));
  expect(await one(plugin)).toEqual({
    ...before,
    source: { ...before.source, owner: "fork" },
  });
  const target = { workspaceId, skillId: before.skills[0]!.id };
  await expect(mira.ask(endpoints.skill, target, null)).resolves.toMatchObject({
    version: 2,
    newest: { body: "Two" },
    source: { owner: "fork" },
  });
  await add(upload(first));
  expect(await one(plugin)).toEqual({ ...before, source: { kind: "uploaded" } });
});

it("brings back where a version came from together with its text", async () => {
  const [plugin, skill] = [unique(), unique()];
  const text = (body: string) => pluginFiles(plugin, { [skill]: body });
  await add(upload(text("Uploaded")));
  const target = { workspaceId, skillId: (await one(plugin)).skills[0]!.id };
  const first = gitHub.push("acme/" + plugin, text("Acme"));
  await add(link("acme/" + plugin));
  gitHub.push("fork/" + plugin, text("Fork"));
  await add(link("fork/" + plugin));
  const restore = (number: number, base: number) =>
    mira.ask(endpoints.restoreSkill, { ...target, number: String(number) }, { base });

  await expect(restore(2, 3)).resolves.toMatchObject({
    source: { kind: "github", owner: "acme", commit: first, latest: null },
    newest: { body: "Acme", commit: first },
  });
  const copyOf = (version: number) =>
    mira.ask(endpoints.copySkill, target, {
      id: randomUUID(),
      name: unique(),
      isMine: true,
      version,
    });
  expect((await copyOf(3)).newest.reason).toContain(
    `github.com/fork/${plugin}/skills/${skill} at `,
  );
  expect((await copyOf(1)).newest.reason).toBe(`Copied from ${skill}, version 1`);

  await expect(restore(1, 4)).resolves.toMatchObject({
    version: 5,
    source: { kind: "uploaded" },
    newest: { body: "Uploaded", commit: null },
  });
  expect(await listed(jay, workspaceId)).toContain(skill);
  expect((await edit(jay, target, "Ours")).version).toBe(6);
  expect((await preview(upload(text("Uploaded")))).skills[0]?.installed).toMatchObject([
    { state: "same" },
  ]);
});

it("offers more parts of a new version and names those it no longer has", async () => {
  const [plugin, stays, goes, comes] = [unique(), unique(), unique(), unique()];
  const [mailbox, parcels] = [unique(), unique()];
  const from = link("acme/" + plugin);
  gitHub.push("acme/" + plugin, pluginFiles(plugin, { [stays]: "Go", [goes]: "Go" }, [mailbox]));
  await add(from);
  const before = await one(plugin);
  gitHub.push("acme/" + plugin, pluginFiles(plugin, { [stays]: "Go", [comes]: "Go" }, [parcels]));

  const next = await preview(from);
  expect(new Map(next.skills.map((it) => [it.skill?.name, it.installed[0]?.state]))).toEqual(
    new Map([
      [stays, "same"],
      [comes, undefined],
    ]),
  );
  expect(next.servers).toMatchObject([{ name: parcels, state: "new" }]);
  const gone = [
    { kind: "skill", name: goes, id: before.skills.find(({ name }) => name === goes)?.id },
    { kind: "server", name: mailbox, id: before.servers[0]?.id },
  ];
  expect(next.plugin?.gone).toMatchObject(gone);
  await add(from, { only: [comes] });
  const after = await one(plugin);
  expect(new Set(names(after.skills))).toEqual(new Set([stays, goes, comes]));
  expect(names(after.servers)).toEqual([mailbox]);
});

it("keeps the rest when one part is removed alone, and goes with its last part", async () => {
  const [plugin, skill, server] = [unique(), unique(), unique()];
  const from = upload(pluginFiles(plugin, { [skill]: "Go" }, [server]));
  await add(from);
  const { skills, servers } = await one(plugin);
  const target = { workspaceId, skillId: skills[0]!.id };
  await mira.ask(endpoints.archiveSkill, target, null);
  expect(await one(plugin)).toMatchObject({ skills: [{ isArchived: true }], servers });
  await mira.ask(endpoints.removeServer, { workspaceId, serverId: servers[0]!.id }, null);
  expect(await one(plugin)).toMatchObject({ skills: [{ isArchived: true }], servers: [] });
  const again = await preview(from);
  expect(again.skills[0]?.installed).toMatchObject([{ id: target.skillId, archived: true }]);
  expect(again.servers).toMatchObject([{ state: "new" }]);

  await add(from);
  expect(await one(plugin)).toMatchObject({ skills: [{ isArchived: false }] });
  const only = unique();
  await add(upload(pluginFiles(only, {}, [server + "2"])));
  const [last] = (await one(only)).servers;
  await mira.ask(endpoints.removeServer, { workspaceId, serverId: last!.id }, null);
  expect(await named(only)).toEqual([]);
});

it("removes only what the person was shown", async () => {
  const [plugin, skill, server] = [unique(), unique(), unique()];
  const from = upload(pluginFiles(plugin, { [skill]: "Go" }, [server]));
  await add(from, { only: [skill] });
  const shown = await one(plugin);
  const skillId = shown.skills[0]!.id;
  await add(from);
  const changed = problem(409, "changed_elsewhere");
  await expect(outcome(remove(shown))).resolves.toEqual(changed);
  await expect(outcome(remove(shown, jay))).resolves.toEqual(changed);
  expect(await serversNow()).toContain(server);

  await mira.ask(endpoints.archiveSkill, { workspaceId, skillId }, null);
  const less = await one(plugin);
  await mira.ask(endpoints.unarchiveSkill, { workspaceId, skillId }, null);
  await expect(outcome(remove(less))).resolves.toEqual(changed);
  expect(await listed(mira, workspaceId)).toContain(skill);
  const now = await one(plugin);
  expect((await remove(now)).status).toBe(200);
  expect((await remove(shown)).status).toBe(200);
});

it("lets a member update and remove a plugin that has only skills", async () => {
  const [plugin, skill] = [unique(), unique()];
  await add(upload(pluginFiles(plugin, { [skill]: "One" })));
  await add(upload(pluginFiles(plugin, { [skill]: "Two" })), { person: jay });
  const updated = await one(plugin);
  await expect(
    jay.ask(endpoints.skill, { workspaceId, skillId: updated.skills[0]!.id }, null),
  ).resolves.toMatchObject({ version: 2 });
  expect((await remove(updated, jay)).status).toBe(200);
  expect(await named(plugin)).toEqual([]);
});

it("keeps a Mine plugin to its person, and its servers in one for everyone", async () => {
  const [plugin, skill, server] = [unique(), unique(), unique()];
  await add(upload(pluginFiles(plugin, { [skill]: "Go" }, [server])), { isMine: true });
  const both = await named(plugin);
  const mine = both.find(({ isMine }) => isMine);
  const ours = both.find(({ isMine }) => !isMine);
  expect(both).toHaveLength(2);
  expect(mine).toMatchObject({ skills: [{ name: skill }], servers: [] });
  expect(ours).toMatchObject({ skills: [], servers: [{ name: server }] });
  expect(await named(plugin, jay)).toEqual([ours]);

  // For somebody else there is nothing to remove.
  expect((await remove(mine!, jay)).status).toBe(200);
  expect(await named(plugin)).toEqual(both);
  await mira.ask(endpoints.makeTeamSkill, { workspaceId, skillId: mine!.skills[0]!.id }, null);
  expect(await named(plugin)).toEqual([ours]);
  expect(await listed(jay, workspaceId)).toContain(skill);
});

it("makes a skill that came from the same place alone a part of the plugin", async () => {
  const [plugin, skill] = [unique(), unique()];
  const repository = "acme/" + plugin;
  gitHub.push(repository, pluginFiles(plugin, { [skill]: "Go" }));
  const [alone] = await add(link(`${repository}/tree/HEAD/skills/${skill}`));
  expect(alone?.plugin).toBeNull();
  expect((await preview(link(repository))).skills[0]?.installed).toMatchObject([
    { id: alone?.id, plugin: null, state: "same" },
  ]);
  gitHub.push(repository, pluginFiles(plugin, { [skill]: "Next" }));
  await add(link(repository));
  expect(await one(plugin)).toMatchObject({ skills: [{ id: alone?.id }] });
  expect((await preview(link(repository))).skills[0]?.installed).toMatchObject([
    { id: alone?.id, plugin, state: "review", version: 1 },
  ]);
});

it("is another plugin once its name changes, and names the one its parts belong to", async () => {
  const [plugin, renamed, skill, server] = [unique(), unique(), unique(), unique()];
  const from = link("acme/" + plugin);
  gitHub.push("acme/" + plugin, pluginFiles(plugin, { [skill]: "Go" }, [server]));
  await add(from);
  expect((await preview(from)).plugin?.others).toEqual([]);
  gitHub.push("acme/" + plugin, pluginFiles(renamed, { [skill]: "Go" }, [server]));
  const found = await preview(from);
  expect(found.plugin).toMatchObject({ name: renamed, installed: [], others: [plugin] });
  expect(found.skills[0]?.installed).toMatchObject([{ plugin, state: "same" }]);
  await add(from, { only: [skill] });
  expect(await one(renamed)).toMatchObject({ skills: [{ name: skill }], servers: [] });
  expect(await one(plugin)).toMatchObject({ skills: [], servers: [{ name: server }] });
});

it("does not take a skill that someone wrote under the same name", async () => {
  const [plugin, skill] = [unique(), unique()];
  await addSkill(jay, workspaceId, skill);
  await expect(add(upload(pluginFiles(plugin, { [skill]: "Go" })))).rejects.toThrow("skill_exists");
  expect(await named(plugin)).toEqual([]);
});

it("is one plugin when several people add parts of it at the same time", async () => {
  const [plugin, ...skills] = Array.from({ length: 5 }, unique);
  const from = upload(pluginFiles(plugin!, Object.fromEntries(skills.map((name) => [name, "Go"]))));
  await Promise.all(
    skills.map((name, at) => add(from, { person: at % 2 ? jay : mira, only: [name] })),
  );
  expect(new Set(names((await one(plugin!)).skills))).toEqual(new Set(skills));
});

import { randomBytes, randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { InstallSkillsInput, PreviewSkillsInput } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { gitHub, modelServer, later, outcome, problem, stored } from "./harness.ts";
import type { Person } from "./harness.ts";
import { addSkill, listed, markdown, skillTeam, upload, zipOf } from "./skill-harness.ts";

let mira: Person;
let jay: Person;
let workspaceId: string;

beforeAll(async () => {
  ({ mira, jay, workspaceId } = await skillTeam());
});

const HOUR = 60 * 60 * 1000;
const unique = () => "s" + randomUUID().slice(0, 8);
const linkTo = (repository: string) => ({
  kind: "github" as const,
  link: "https://github.com/" + repository,
});

const preview = (input: PreviewSkillsInput) =>
  jay.ask(endpoints.previewSkills, { workspaceId }, input);
const refused = async (input: PreviewSkillsInput) => {
  const [status, body] = await outcome(jay.call(endpoints.previewSkills, { workspaceId }, input));
  expect(status).toBe(422);
  return body;
};
const install = (from: InstallSkillsInput["from"], paths: Array<string>) => ({
  from,
  audience: { kind: "team" as const },
  servers: [] as InstallSkillsInput["servers"],
  skills: paths.map((path) => ({ id: randomUUID(), base: null, path })),
});

/** Shows what is behind a link and installs the skill at `path`. */
async function installFrom(repository: string, path: string) {
  const { gitHub: shown } = await preview(linkTo(repository));
  if (!shown) {
    throw new Error("The preview names no commit");
  }
  const input = install({ kind: "github", ...shown }, [path]);
  await jay.ask(endpoints.installSkills, { workspaceId }, input);
  return { workspaceId, skillId: input.skills[0]?.id ?? "" };
}
type Target = Awaited<ReturnType<typeof installFrom>>;

const read = (target: Target) => jay.ask(endpoints.skill, target, null);
const check = (target: Target, isAsked = true) =>
  jay.ask(endpoints.checkSkill, target, { isAsked });

const folder = (name: string, body = "Go") => ({
  [`${name}/SKILL.md`]: `---\nname: ${name}\ndescription: Writes it\nlicense: MIT\n---\n${body}`,
  [`${name}/scripts/run.sh*`]: "echo run",
  [`${name}/references/guide.md`]: "Read me",
});

describe("installing from GitHub", () => {
  it("shows every file before anything is stored, and installs the commit it showed", async () => {
    const name = unique();
    const repository = "acme/" + name;
    const shown = gitHub.push(repository, {
      ...folder(name),
      [`${name}/link`]: "x",
      "README.md": "Skills",
    });
    const found = await preview(linkTo(repository));
    expect(found.gitHub).toEqual({
      commit: shown,
      source: { kind: undefined, owner: "acme", repo: name, ref: "HEAD", path: "", target: "tree" },
    });
    expect(found.skills).toMatchObject([
      {
        path: name,
        problem: null,
        skill: {
          name,
          body: "Go",
          details: [{ name: "license", value: "MIT" }],
          files: [
            { path: "link", isScript: false },
            { path: "references/guide.md", size: 7, isScript: false, isExecutable: false },
            { path: "scripts/run.sh", size: 8, isScript: true, isExecutable: true },
          ],
        },
      },
    ]);
    expect(await listed(jay, workspaceId)).not.toContain(name);

    gitHub.push(repository, folder(name, "Moved"));
    const input = install({ kind: "github", commit: shown, source: found.gitHub!.source }, [name]);
    const [made] = await jay.ask(endpoints.installSkills, { workspaceId }, input);
    expect(made).toMatchObject({
      name,
      version: 1,
      source: { kind: "github", owner: "acme", repo: name, path: name, commit: shown },
    });
    const target = { workspaceId, skillId: input.skills[0]?.id ?? "" };
    await expect(read(target)).resolves.toMatchObject({
      newest: { body: "Go", commit: shown, details: [{ name: "license", value: "MIT" }] },
    });
    await expect(jay.ask(endpoints.installSkills, { workspaceId }, input)).resolves.toEqual([made]);
    await expect(
      outcome(
        jay.call(
          endpoints.installSkills,
          { workspaceId },
          { ...input, audience: { kind: "mine" } },
        ),
      ),
    ).resolves.toEqual(problem(409, "already_created"));
    expect(gitHub.requests.filter((path) => path.startsWith(repository))).toEqual([
      `${repository}/zip/HEAD`,
      `${repository}/zip/${shown}`,
      `${repository}/zip/${shown}`,
      `${repository}/zip/${shown}`,
    ]);
  });

  it("adds all chosen skills or none", async () => {
    const [good, taken] = [unique(), unique()];
    await addSkill(mira, workspaceId, taken);
    gitHub.push("acme/" + good, { ...folder(good), ...folder(taken) });
    const { gitHub: shown } = await preview(linkTo("acme/" + good));
    const input = install({ kind: "github", ...shown! }, [good, taken]);
    await expect(
      outcome(jay.call(endpoints.installSkills, { workspaceId }, input)),
    ).resolves.toEqual(problem(409, "skill_exists"));
    const twins = install({ kind: "github", ...shown! }, [good, "missing"]);
    const [status] = await outcome(jay.call(endpoints.installSkills, { workspaceId }, twins));
    expect(status).toBe(422);
    expect(await listed(jay, workspaceId)).not.toContain(good);
  });

  it("says what is wrong and stores nothing", async () => {
    const before = await stored(workspaceId);
    expect(await refused(linkTo("acme/private"))).toContain(
      "There is no public repository or branch at this link.",
    );
    expect(await refused({ kind: "github", link: "https://example.com/a/b" })).toContain(
      "Use a public GitHub repository",
    );
    const name = unique();
    gitHub.push("acme/" + name, folder(name));
    gitHub.faults.push((response) => response.writeHead(429, { "retry-after": "120" }).end());
    expect(await refused(linkTo("acme/" + name))).toContain("Try again in 2 minutes");
    gitHub.faults.push((response) => response.writeHead(500).end());
    expect(await refused(linkTo("acme/" + name))).toContain("Try again later");
    gitHub.faults.push((response) => {
      response.writeHead(200, { "content-length": "1000" });
      response.write("half", () => response.destroy());
    });
    expect(await refused(linkTo("acme/" + name))).toContain("Could not download");
    expect(await stored(workspaceId)).toEqual(before);
  });
});

const pluginFiles = (name: string, url: string, text = "First") => {
  const schema = "https://agent-plugins.org/schemas/1.1.0/";
  return {
    "plugin.json": JSON.stringify({ name, $schema: schema + "plugin.schema.json" }),
    "mcp.json": JSON.stringify({
      $schema: schema + "mcp.schema.json",
      mcpServers: { [name]: { type: "streamable-http", url } },
    }),
    [`skills/${name}/SKILL.md`]: markdown(name, text),
  };
};

it("previews an unresolved plugin host and checks it only when selected", async () => {
  const name = unique();
  const address = "https://" + name + ".invalid/mcp";
  const from = upload(pluginFiles(name, address));
  expect((await preview(from)).servers).toEqual([{ name, address, installed: [] }]);
  await expect(
    mira.ask(
      endpoints.installSkills,
      { workspaceId },
      { ...install(from, []), servers: [{ name, base: null }] },
    ),
  ).rejects.toThrow("skill_refused");
});

it("updates a release zip when its top folder changes", async () => {
  const name = unique();
  const release = (version: string) =>
    zipOf(
      Object.fromEntries(
        Object.entries(pluginFiles(name, modelServer.origin + "/mail", version)).map(
          ([path, text]) => [name + "-" + version + "/" + path, text],
        ),
      ),
    );
  const first = release("1.0");
  const path = (await preview(first)).skills[0]!.path;
  const [made] = await jay.ask(endpoints.installSkills, { workspaceId }, install(first, [path]));
  const id = made!.id;
  const next = release("1.1");
  expect((await preview(next)).skills[0]).toMatchObject({
    path,
    installed: [{ id, state: "changed" }],
  });
  await jay.ask(
    endpoints.installSkills,
    { workspaceId },
    { ...install(next, []), skills: [{ id, path, base: 1 }] },
  );
  expect((await read({ workspaceId, skillId: id })).newest).toMatchObject({
    number: 2,
    body: "1.1",
  });
});

it("keeps a personal edit when the uploaded plugin has not changed", async () => {
  const name = unique();
  const from = upload(pluginFiles(name, modelServer.origin + "/mail"));
  const path = "skills/" + name;
  const [made] = await jay.ask(endpoints.installSkills, { workspaceId }, install(from, [path]));
  const id = made!.id;
  const target = { workspaceId, skillId: id };
  await jay.ask(endpoints.saveSkill, target, {
    name,
    description: "Revised",
    body: "My edit",
    base: 1,
    reason: "",
    files: [],
  });
  expect((await preview(from)).skills[0]?.installed).toMatchObject([{ id, state: "same" }]);
  await jay.ask(
    endpoints.installSkills,
    { workspaceId },
    { ...install(from, []), skills: [{ id, path, base: 2 }] },
  );
  expect((await read(target)).newest).toMatchObject({ number: 2, body: "My edit" });
});

it("restores an archived plugin skill and applies an uploaded change once", async () => {
  const name = unique();
  const path = "skills/" + name;
  const version = (text: string) => upload(pluginFiles(name, modelServer.origin + "/mail", text));
  const first = version("First");
  const [saved] = await jay.ask(endpoints.installSkills, { workspaceId }, install(first, [path]));
  const id = saved!.id;
  await jay.ask(endpoints.archiveSkill, { workspaceId, skillId: id }, null);
  expect((await preview(first)).skills[0]?.installed).toMatchObject([
    { id, archived: true, state: "same" },
  ]);
  expect(
    await jay.ask(endpoints.installSkills, { workspaceId }, install(first, [path])),
  ).toMatchObject([{ id, isArchived: false, version: 1 }]);
  const next = { ...install(version("Next"), []), skills: [{ id, path, base: 1 }] };
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await jay.ask(endpoints.installSkills, { workspaceId }, next)).toMatchObject([
      { id, version: 2 },
    ]);
  }
  await expect(
    jay.ask(endpoints.installSkills, { workspaceId }, { ...next, from: first }),
  ).rejects.toThrow("changed_elsewhere");
});

it("updates one plugin across commits, keeps skills pinned and drops accounts at a new address", async () => {
  const name = unique();
  const repo = "test/" + name;
  const path = "skills/" + name;
  const address = modelServer.origin + "/mail/guest";
  const first = pluginFiles(name, address);
  gitHub.push(repo, first);
  const read = async () => {
    const shown = await preview(linkTo(repo));
    const previous = shown.servers[0]!.installed[0];
    const known = shown.skills[0]!.installed[0];
    return {
      previous,
      known,
      input: {
        ...install({ kind: "github", ...shown.gitHub! }, []),
        skills: [{ path, id: known?.id ?? randomUUID(), base: known?.version ?? null }],
        servers: [{ name, base: previous ? { id: previous.id, address: previous.address } : null }],
      },
    };
  };
  const save = (input: InstallSkillsInput) =>
    mira.ask(endpoints.installSkills, { workspaceId }, input);
  const initial = await read();
  const second = await read();
  const [[made], [again]] = await Promise.all([save(initial.input), save(second.input)]);
  const id = made!.id;
  expect(again!.id).toBe(id);
  gitHub.push(repo, { ...first, "README.md": "changed" });
  const same = await read();
  expect(same.known).toMatchObject({ id, state: "same" });
  expect(same.previous).toMatchObject({ address });
  await save(same.input);
  const serverId = same.previous!.id;
  await jay.ask(
    endpoints.connectAccount,
    { workspaceId, serverId },
    {
      owner: { kind: "me" },
      revision: null,
      requestId: randomUUID(),
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      label: "Mine",
      method: { kind: "discover", clientId: null },
    },
  );
  const servers = async () =>
    (await jay.ask(endpoints.mcpServers, { workspaceId }, null)).filter((it) => it.name === name);
  expect(await servers()).toMatchObject([{ id: serverId, accounts: [{ label: "Mine" }] }]);
  const next = modelServer.origin + "/mail/skills";
  const commit = gitHub.push(repo, pluginFiles(name, next, "Second"));
  const changed = await read();
  expect(changed.known).toMatchObject({ id, state: "review" });
  expect(await save(changed.input)).toMatchObject([{ id, version: 1, source: { latest: null } }]);
  expect(await check({ workspaceId, skillId: id })).toMatchObject({ source: { latest: commit } });
  expect(await servers()).toMatchObject([{ id: serverId, address: next, accounts: [] }]);
  expect((await read()).previous?.address).toBe(next);
  await expect(save(same.input)).rejects.toThrow("changed_elsewhere");
  await jay.ask(endpoints.applySkillUpdate, { workspaceId, skillId: id }, { base: 1, commit });
  expect((await read()).known).toMatchObject({ id, state: "same", version: 2 });
});

it("requires confirmation to adopt a manually added server", async () => {
  const name = unique();
  const serverId = randomUUID();
  const address = modelServer.origin + "/mail";
  await mira.ask(
    endpoints.addServer,
    { workspaceId, serverId },
    { name, address, agentId: null, headers: {} },
  );
  const from = upload(pluginFiles(name, address));
  const input = install(from, []);
  expect((await preview(from)).servers[0]?.installed).toEqual([
    { id: serverId, address, audience: { kind: "team" }, state: "manual" },
  ]);
  const save = (base: { id: string; address: string } | null) =>
    mira.ask(endpoints.installSkills, { workspaceId }, { ...input, servers: [{ name, base }] });
  await expect(save(null)).rejects.toThrow("changed_elsewhere");
  await save({ id: serverId, address });
  expect((await preview(from)).servers[0]?.installed).toMatchObject([
    { id: serverId, state: "same" },
  ]);
});

it("previews servers with skills, validates the choices and installs once or not at all", async () => {
  const name = unique();
  const schema = "https://agent-plugins.org/schemas/1.1.0/";
  const address = modelServer.origin + "/mail/skills";
  const good = { type: "streamable-http", url: address };
  const plugin = {
    "plugin.json": JSON.stringify({ name, $schema: schema + "plugin.schema.json" }),
    "mcp.json": JSON.stringify({
      $schema: schema + "mcp.schema.json",
      mcpServers: {
        Mail: good,
        Other: { ...good, url: modelServer.origin + "/mail" },
        Local: { type: "stdio" },
        Secret: { ...good, headers: { Authorization: "never-import" } },
        Private: { ...good, url: "https://127.0.0.1/" },
      },
    }),
  };
  const path = "skills/" + name;
  const repo = "test/" + name;
  gitHub.push(repo, { ...plugin, [path + "/SKILL.md"]: markdown(name) });
  const shown = await preview(linkTo(repo));
  expect(shown.servers).toEqual([
    { name: "Mail", address, installed: [] },
    { name: "Other", address: modelServer.origin + "/mail", installed: [] },
  ]);
  expect(shown.skipped.map((item) => item.path)).toEqual([
    "mcp.json · Local",
    "mcp.json · Secret",
    "mcp.json · Private",
  ]);
  expect(shown.skipped[0]?.reason).not.toContain("headers");
  expect(shown.skipped[1]?.reason).toContain("headers");
  expect(JSON.stringify(shown)).not.toContain("never-import");
  const servers = async () =>
    (await mira.ask(endpoints.mcpServers, { workspaceId }, null)).filter(
      (it) => it.name === "Mail" || it.name === "Other",
    );
  expect(await servers()).toEqual([]);
  const from = { kind: "github" as const, ...shown.gitHub! };
  const input = { ...install(from, [path]), servers: [{ name: "Mail", base: null }] };
  await expect(jay.ask(endpoints.installSkills, { workspaceId }, input)).rejects.toThrow(
    "forbidden",
  );
  await expect(
    mira.ask(
      endpoints.installSkills,
      { workspaceId },
      { ...input, servers: [{ name: "Secret", base: null }] },
    ),
  ).rejects.toThrow("skill_refused");
  expect(await listed(mira, workspaceId)).not.toContain(name);
  gitHub.push(repo, { "README.md": "changed" });
  const made = await mira.ask(endpoints.installSkills, { workspaceId }, input);
  expect(made).toMatchObject([{ name }]);
  expect(
    await mira.ask(
      endpoints.installSkills,
      { workspaceId },
      { ...install(from, [path]), servers: [{ name: "Mail", base: null }] },
    ),
  ).toEqual(made);
  expect(await servers()).toMatchObject([
    { name: "Mail", address, accounts: [], plugin: { name } },
  ]);
  const fork = "another/" + name;
  gitHub.push(fork, plugin);
  expect(await preview(linkTo(fork))).toMatchObject({
    servers: [{ installed: [{ state: "same" }] }, { installed: [] }],
    plugin: {
      installed: [
        { audience: { kind: "team" }, source: { kind: "github", owner: "test", repo: name } },
      ],
    },
  });
  const renamed = pluginFiles(name, address);
  renamed["mcp.json"] = JSON.stringify({
    $schema: schema + "mcp.schema.json",
    mcpServers: { Letters: good },
  });
  expect((await preview(upload(renamed))).plugin?.gone).toMatchObject([
    { kind: "server", name: "Mail" },
  ]);
  const broken = upload({ ...plugin, [path + "/SKILL.md"]: markdown(name, "Different") });
  await expect(
    mira.ask(
      endpoints.installSkills,
      { workspaceId },
      { ...install(broken, [path]), servers: [{ name: "Other", base: null }] },
    ),
  ).rejects.toThrow("changed_elsewhere");
  expect(await servers()).toHaveLength(1);
  const only = zipOf(plugin);
  expect((await preview(only)).skills).toEqual([]);
  await mira.ask(
    endpoints.installSkills,
    { workspaceId },
    { ...install(only, []), servers: [{ name: "Other", base: null }] },
  );
  expect(await servers()).toHaveLength(2);
  const bad = await preview(
    upload({ ...plugin, "mcp.json": "{", [path + "/SKILL.md"]: markdown(name) }),
  );
  expect(bad.skills).toHaveLength(1);
  expect(bad.skipped).toMatchObject([{ path: "mcp.json" }]);
});

describe("installing an upload", () => {
  it("takes a zip, a folder and a single file", async () => {
    for (const make of [
      (name: string) => zipOf({ "SKILL.md": markdown(name), "a.md": "A" }),
      (name: string) => upload({ [`${name}/SKILL.md`]: markdown(name), [`${name}/a.md`]: "A" }),
      (name: string) => upload({ "SKILL.md": markdown(name) }),
    ]) {
      const name = unique();
      const from = make(name);
      const found = await preview(from);
      expect(found.gitHub).toBeNull();
      const [item] = found.skills;
      expect(item?.skill?.name).toBe(name);
      const input = {
        ...install(from, [item?.path ?? "?"]),
        audience: { kind: "mine" as const },
      };
      const [made] = await jay.ask(endpoints.installSkills, { workspaceId }, input);
      expect(made).toMatchObject({ name, isMine: true, source: { kind: "uploaded" } });
      expect(await listed(mira, workspaceId)).not.toContain(name);
    }
  });

  it("names what is wrong with each skill beside the good ones, and installs only those", async () => {
    const name = unique();
    const from = upload({
      [`${name}/SKILL.md`]: markdown(name),
      "broken/SKILL.md": "No frontmatter",
    });
    const { skills } = await preview(from);
    expect(skills.map(({ path, problem: why }) => [path, why === null])).toEqual([
      ["broken", false],
      [name, true],
    ]);
    const broken = install(from, [name, "broken"]);
    const [status] = await outcome(jay.call(endpoints.installSkills, { workspaceId }, broken));
    expect(status).toBe(422);
    expect(await listed(jay, workspaceId)).not.toContain(name);
  });

  it("refuses a folder over the limit and a zip that is none", async () => {
    const large = Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => [`${index}`, randomBytes(4_100_000)]),
    );
    const { skills } = await preview(zipOf({ "SKILL.md": markdown(unique()), ...large }));
    expect(skills[0]?.problem).toContain("limit");
    expect(await refused(upload({ "skill.zip": "no zip" }))).toContain("zip");
    expect(await refused(upload({ "notes.md": "Text" }))).toContain("There is no SKILL.md");
  });
});

describe("an update at the source", () => {
  it("waits for a person, shows what changes with scripts first, and is applied as shown", async () => {
    const name = unique();
    const repository = "acme/" + name;
    const first = gitHub.push(repository, folder(name));
    const target = await installFrom(repository, name);
    const moved = gitHub.push(repository, {
      ...folder(name, "New text"),
      [`${name}/scripts/run.sh*`]: "echo new",
      [`${name}/logo.bin`]: new Uint8Array([0, 1, 255]),
    });
    await expect(read(target)).resolves.toMatchObject({ version: 1, newest: { body: "Go" } });
    await expect(check(target)).resolves.toMatchObject({
      version: 1,
      source: { commit: first, latest: moved },
      newest: { body: "Go" },
    });
    // A later look finds another commit, and what is on screen stays the same.
    const later = gitHub.push(repository, folder(name, "Newer still"));
    await expect(check(target)).resolves.toMatchObject({ source: { latest: later } });
    const input = { base: 1, commit: moved };
    const update = await jay.ask(endpoints.skillUpdate, target, input);
    expect(update).toEqual({
      files: [
        {
          path: "scripts/run.sh",
          isScript: true,
          before: { text: "echo run", isExecutable: true },
          after: { text: "echo new", isExecutable: true },
        },
        {
          path: "SKILL.md",
          isScript: false,
          before: { text: expect.stringContaining("Go"), isExecutable: false },
          after: { text: expect.stringContaining("New text"), isExecutable: false },
        },
        {
          path: "logo.bin",
          isScript: false,
          before: null,
          after: { text: null, isExecutable: false },
        },
      ],
    });
    const applied = await jay.ask(endpoints.applySkillUpdate, target, input);
    expect(applied).toMatchObject({
      version: 2,
      source: { commit: moved, latest: later },
      newest: { body: "New text", reason: "Updated from GitHub", commit: moved },
    });
    await expect(outcome(mira.call(endpoints.applySkillUpdate, target, input))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
  });

  it("is none when only other folders changed", async () => {
    const name = unique();
    gitHub.push("acme/" + name, folder(name));
    const target = await installFrom("acme/" + name, name);
    gitHub.push("acme/" + name, { ...folder(name), "other/SKILL.md": markdown("other") });
    await expect(check(target)).resolves.toMatchObject({ source: { latest: null } });
  });

  it("shows when a script only became executable", async () => {
    const name = unique();
    const path = `${name}/run.sh`;
    gitHub.push("acme/" + name, { ...folder(name), [path]: "echo go" });
    const target = await installFrom("acme/" + name, name);
    const commit = gitHub.push("acme/" + name, { ...folder(name), [path + "*"]: "echo go" });
    await expect(check(target)).resolves.toMatchObject({ source: { latest: commit } });
    await expect(
      jay.ask(endpoints.skillUpdate, target, { base: 1, commit }),
    ).resolves.toMatchObject({
      files: [
        {
          path: "run.sh",
          before: { text: "echo go", isExecutable: false },
          after: { text: "echo go", isExecutable: true },
        },
      ],
    });
  });

  it("is looked for once an hour, or when someone asks", async () => {
    const name = unique();
    const repository = "acme/" + name;
    gitHub.push(repository, folder(name));
    const target = await installFrom(repository, name);
    const asked = () => gitHub.requests.filter((path) => path.startsWith(repository)).length;
    const before = asked();
    await check(target, false);
    expect(asked()).toBe(before);
    await later(HOUR + 1000, () =>
      Promise.all([check(target, false), check(target, false), check(target, false)]),
    );
    expect(asked()).toBe(before + 1);
    await check(target);
    expect(asked()).toBe(before + 2);
  });

  it("leaves the skill as it is when the source is gone", async () => {
    const name = unique();
    gitHub.push("acme/" + name, folder(name));
    const target = await installFrom("acme/" + name, name);
    gitHub.push("acme/" + name, { "README.md": "Moved away" });
    const [status, body] = await outcome(jay.call(endpoints.checkSkill, target, { isAsked: true }));
    expect(status).toBe(422);
    expect(body).toContain("There is no skill at");
    await expect(read(target)).resolves.toMatchObject({ version: 1, newest: { body: "Go" } });
  });

  it("is offered again after an old version came back", async () => {
    const name = unique();
    const repository = "acme/" + name;
    const first = gitHub.push(repository, folder(name));
    const target = await installFrom(repository, name);
    const moved = gitHub.push(repository, folder(name, "Two"));
    await check(target);
    await jay.ask(endpoints.applySkillUpdate, target, { base: 1, commit: moved });
    const old = { ...target, number: "1" };
    await expect(jay.ask(endpoints.restoreSkill, old, { base: 2 })).resolves.toMatchObject({
      version: 3,
      source: { commit: first, latest: null },
      newest: { body: "Go" },
    });
    await expect(check(target, false)).resolves.toMatchObject({ source: { latest: moved } });
  });
});

it("changes a skill from GitHub only through its source, and a copy of it freely", async () => {
  const name = unique();
  const repository = "acme/" + name;
  gitHub.push(repository, folder(name));
  const target = await installFrom(repository, name);
  const edit = {
    name,
    description: "Mine now",
    body: "Changed",
    base: 1,
    reason: "",
    files: [],
  };
  await expect(outcome(jay.call(endpoints.saveSkill, target, edit))).resolves.toEqual(
    problem(409, "skill_pinned"),
  );
  const id = randomUUID();
  const copied = { workspaceId, skillId: id };
  const copy = await jay.ask(endpoints.copySkill, target, {
    id,
    name: name + "-ours",
    audience: { kind: "team" },
    version: 1,
  });
  expect(copy.newest).toMatchObject({
    reason: expect.stringContaining(`Copied from github.com/${repository}/${name} at `),
    files: [{ path: "references/guide.md" }, { path: "scripts/run.sh", isExecutable: true }],
  });
  await jay.ask(endpoints.saveSkill, copied, { ...edit, name: name + "-ours" });
  gitHub.push(repository, folder(name, "Upstream"));
  const moved = (await check(target)).source;
  await jay.ask(endpoints.applySkillUpdate, target, {
    base: 1,
    commit: moved.kind === "github" ? (moved.latest ?? "") : "",
  });
  await expect(check(copied)).resolves.toMatchObject({
    source: { kind: "written" },
    newest: { body: "Changed" },
  });
});

it("installs a skill with 200 files, which come out as they went in", async () => {
  const name = unique();
  const files = Object.fromEntries(
    Array.from({ length: 199 }, (_, index) => [`references/${index}.md`, `File ${index}`]),
  );
  const from = zipOf({ "SKILL.md": markdown(name), ...files });
  const input = install(from, [""]);
  await jay.ask(endpoints.installSkills, { workspaceId }, input);
  const target = { workspaceId, skillId: input.skills[0]?.id ?? "", number: "1" };
  const { content } = await jay.ask(endpoints.skillZip, target, null);
  const again = await preview({ kind: "upload", files: [{ path: "again.zip", content }] });
  expect(again.skills[0]?.skill?.files).toHaveLength(199);
  await expect(
    jay.ask(endpoints.skillFile, target, { path: "references/150.md" }),
  ).resolves.toEqual({ text: "File 150" });
});

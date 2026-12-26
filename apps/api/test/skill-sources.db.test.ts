import { randomBytes, randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { InstallSkillsInput, PreviewSkillsInput } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { gitHub, later, outcome, problem, stored } from "./harness.ts";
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
const install = (from: InstallSkillsInput["from"], paths: Array<string>, isMine = false) => ({
  from,
  isMine,
  skills: paths.map((path) => ({ id: randomUUID(), path })),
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
      outcome(jay.call(endpoints.installSkills, { workspaceId }, { ...input, isMine: true })),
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
      const input = install(from, [item?.path ?? "?"], true);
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
    isMine: false,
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

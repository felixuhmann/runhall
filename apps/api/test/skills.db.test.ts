import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { Audience, SaveSkillInput, Skill } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { outcome, problem, stored, unrestricted, untilBlocked } from "./harness.ts";
import type { Person } from "./harness.ts";
import {
  addAgent,
  addSkill,
  base64,
  listed,
  markdown,
  skillTeam,
  upload,
  written,
} from "./skill-harness.ts";

let mira: Person;
let jay: Person;
let workspaceId: string;

type Target = Awaited<ReturnType<typeof addSkill>>;

beforeAll(async () => {
  ({ mira, jay, workspaceId } = await skillTeam());
});

const read = (reader: Person, target: Target) => reader.ask(api.skills.read, target, null);

/** What saving the skill as it is would send. */
const inputOf = ({ newest }: Skill): SaveSkillInput => ({
  name: newest.name,
  description: newest.description,
  body: newest.body,
  base: newest.number,
  reason: "",
  files: newest.files.map(({ path, isExecutable }) => ({ path, content: null, isExecutable })),
});

const edit = async (editor: Person, target: Target, change: Partial<SaveSkillInput>) =>
  editor.ask(api.skills.save, target, { ...inputOf(await read(editor, target)), ...change });

const textOf = async (reader: Person, target: Target, number: number, path: string) =>
  (await reader.ask(api.skills.readFile, { ...target, number: String(number) }, { path })).text;

const unique = () => "s" + randomUUID().slice(0, 8);

const team: Audience = { kind: "team" };
const mine: Audience = { kind: "mine" };
const makeWith = (change: object) =>
  outcome(
    mira.call(
      api.skills.create,
      { workspaceId, skillId: randomUUID() },
      { ...written(unique()), audience: team, files: [], ...change },
    ),
  );
const file = (path: string) => ({ path, content: base64("x"), isExecutable: false });
const copyOf = (name: string) => ({ id: randomUUID(), name, audience: mine, version: 1 });
const megabytes = (count: number) => new Uint8Array(count * 1_000_000);

describe("a skill written by hand", () => {
  it("is there with its files, and once when the request is repeated", async () => {
    const target = { workspaceId, skillId: randomUUID() };
    const name = unique();
    const input = {
      ...written(name),
      audience: team,
      files: [
        { path: "references/guide.md", content: base64("Read me"), isExecutable: false },
        { path: "check.sh", content: base64("echo"), isExecutable: true },
      ],
    };
    const made = await mira.ask(api.skills.create, target, input);
    expect(made).toMatchObject({
      name,
      isMine: false,
      version: 1,
      by: "Mira",
      source: { kind: "written" },
      newest: {
        body: "Go",
        details: [],
        files: [
          { path: "check.sh", size: 4, isScript: true, isExecutable: true },
          { path: "references/guide.md", size: 7, isScript: false, isExecutable: false },
        ],
      },
    });
    await expect(mira.ask(api.skills.create, target, input)).resolves.toEqual(made);
    await expect(outcome(jay.call(api.skills.create, target, input))).resolves.toEqual(
      problem(409, "already_created"),
    );
    await expect(textOf(jay, target, 1, "references/guide.md")).resolves.toBe("Read me");
    await edit(jay, target, { body: "By Jay" });
    await expect(mira.ask(api.skills.create, target, input)).resolves.toMatchObject({
      newest: { number: 2, body: "By Jay" },
    });
  });

  it("is not taken for another one that was sent with its ID", async () => {
    const target = { workspaceId, skillId: randomUUID() };
    const input = { ...written(unique()), audience: team, files: [file("a.md")] };
    await mira.ask(api.skills.create, target, input);
    for (const change of [
      { body: "Second" },
      { description: "Second" },
      { audience: mine },
      { files: [] },
      { files: [{ ...file("a.md"), content: base64("y") }] },
      { files: [{ ...file("a.md"), isExecutable: true }] },
    ]) {
      await expect(
        outcome(mira.call(api.skills.create, target, { ...input, ...change })),
      ).resolves.toEqual(problem(409, "already_created"));
    }
    await expect(read(mira, target)).resolves.toMatchObject({ version: 1, newest: { body: "Go" } });
  });

  it("is made, copied and installed once when a request comes twice at the same time", async () => {
    const source = await addSkill(mira, workspaceId, unique());
    const [created, copied, installed] = [unique(), unique(), unique()];
    const target = { workspaceId, skillId: randomUUID() };
    const copy = copyOf(copied);
    const chosen = [{ id: randomUUID(), base: null, path: "" }];
    const from = upload({ "SKILL.md": markdown(installed) });
    for (const send of [
      () =>
        mira.call(api.skills.create, target, {
          ...written(created),
          audience: team,
          files: [],
        }),
      () => mira.call(api.skills.copy, source, copy),
      () =>
        mira.call(
          api.skills.install,
          { workspaceId },
          { from, servers: [], audience: team, skills: chosen },
        ),
    ]) {
      const answers = await unrestricted(async (tx) => {
        await tx.$executeRaw`LOCK TABLE "skill" IN SHARE MODE`;
        const both = [send(), send()].map(outcome);
        await untilBlocked(tx, 2);
        return both;
      });
      const [one, other] = await Promise.all(answers);
      expect(one?.[0]).toBe(200);
      expect(other).toEqual(one);
    }
    const names = await listed(mira, workspaceId);
    for (const name of [created, copied, installed]) {
      expect(names.filter((it) => it === name)).toHaveLength(1);
    }
  });

  it("keeps to the format", async () => {
    for (const change of [
      { name: "Weekly report" },
      { name: "a--b" },
      { description: "" },
      { description: "x".repeat(1025) },
      { body: " \n" },
    ]) {
      await expect(makeWith(change)).resolves.toEqual(problem(400, "invalid"));
    }
    for (const [files, said] of [
      [[file("../up.md")], "Unsafe path"],
      [[file("/etc/passwd")], "Unsafe path"],
      [[file("a.md"), file("A.md")], "Conflicting file path"],
      [[file("skill.md")], "Write them in their own field"],
    ] as const) {
      const [status, body] = await makeWith({ files });
      expect(status).toBe(422);
      expect(body).toContain(said);
    }
  });

  it("shares its name with no other skill that the person sees, until that is archived", async () => {
    const name = unique();
    const first = await addSkill(mira, workspaceId, name);
    const make = (maker: Person, audience: Audience) =>
      outcome(
        maker.call(
          api.skills.create,
          { workspaceId, skillId: randomUUID() },
          { ...written(name), audience, files: [] },
        ),
      );
    await expect(make(jay, team)).resolves.toEqual(problem(409, "skill_exists"));
    await expect(make(jay, mine)).resolves.toEqual(problem(409, "skill_exists"));
    const other = await addSkill(jay, workspaceId, unique());
    await expect(
      outcome(jay.call(api.skills.save, other, { ...inputOf(await read(jay, other)), name })),
    ).resolves.toEqual(problem(409, "skill_exists"));
    await mira.ask(api.skills.archive, first, null);
    const [status] = await make(jay, team);
    expect(status).toBe(200);
    await expect(outcome(mira.call(api.skills.unarchive, first, null))).resolves.toEqual(
      problem(409, "skill_exists"),
    );
  });

  it("has one winner when two people take a name at once", async () => {
    const name = unique();
    const answers = await Promise.all(
      [mira, jay, mira, jay].map((maker) =>
        outcome(
          maker.call(
            api.skills.create,
            { workspaceId, skillId: randomUUID() },
            { ...written(name), audience: team, files: [] },
          ),
        ),
      ),
    );
    expect(answers.map(([status]) => Number(status)).toSorted((a, b) => a - b)).toEqual([
      200, 409, 409, 409,
    ]);
    const names = await listed(mira, workspaceId);
    expect(names.filter((it) => it === name)).toHaveLength(1);
  });
});

describe("saving a skill", () => {
  it("keeps a name that a team skill has too, and takes no new one like that", async () => {
    const name = unique();
    const his = await addSkill(jay, workspaceId, name, { audience: mine });
    // Mira cannot see that Jay has one of this name.
    await addSkill(mira, workspaceId, name);
    const saved = await edit(jay, his, { body: "Changed" });
    expect(saved.newest).toMatchObject({ number: 2, name, body: "Changed" });
    await expect(
      jay.ask(api.skills.restore, { ...his, number: "1" }, { base: 2 }),
    ).resolves.toMatchObject({ version: 3 });
    await edit(jay, his, { name: unique() });
    await expect(
      outcome(jay.call(api.skills.restore, { ...his, number: "1" }, { base: 4 })),
    ).resolves.toEqual(problem(409, "skill_exists"));
  });

  it("counts every file of the new folder", async () => {
    const target = await addSkill(mira, workspaceId, unique(), { files: { "keep.md": "Keep" } });
    const input = inputOf(await read(mira, target));
    const more = Array.from({ length: 499 }, (_, index) => file(`${index}.md`));
    const [status, body] = await outcome(
      mira.call(api.skills.save, target, { ...input, files: [...input.files, ...more] }),
    );
    expect(status).toBe(422);
    // With SKILL.md.
    expect(body).toContain("Found 501 files");
  });

  it("says when a file that should stay is gone", async () => {
    const target = await addSkill(mira, workspaceId, unique(), { files: { "a.md": "A" } });
    const input = inputOf(await read(mira, target));
    await edit(jay, target, { files: [] });
    const [status, body] = await outcome(
      mira.call(api.skills.save, target, { ...input, body: "Mine", base: 2 }),
    );
    expect(status).toBe(422);
    expect(body).toContain("a.md is no longer in the newest version");
  });

  it("adds a version with the whole folder and leaves the old one as it was", async () => {
    const files = { "keep.md": "Keep", "drop.md": "Drop", "change.md": "Old" };
    const target = await addSkill(mira, workspaceId, unique(), { files });
    const saved = await edit(jay, target, {
      body: "New",
      reason: "Shorter",
      files: [
        { path: "keep.md", content: null, isExecutable: true },
        { path: "change.md", content: base64("New"), isExecutable: false },
        { path: "add.md", content: base64("Add"), isExecutable: false },
      ],
    });
    expect(saved.newest).toMatchObject({ number: 2, body: "New", reason: "Shorter", by: "Jay" });
    expect(saved.newest.files.map(({ path, isExecutable }) => [path, isExecutable])).toEqual([
      ["add.md", false],
      ["change.md", false],
      ["keep.md", true],
    ]);
    await expect(textOf(mira, target, 2, "keep.md")).resolves.toBe("Keep");
    await expect(textOf(mira, target, 2, "change.md")).resolves.toBe("New");
    await expect(textOf(mira, target, 1, "change.md")).resolves.toBe("Old");
    const old = await mira.ask(api.skills.readVersion, { ...target, number: "1" }, null);
    expect(old.files).toHaveLength(3);
    expect(old.body).toBe("Go");
  });

  it("changes nothing when it already says so, whatever it started from", async () => {
    const target = await addSkill(mira, workspaceId, unique(), { files: { "a.md": "A" } });
    const before = await edit(mira, target, { body: "Two" });
    await expect(edit(jay, target, { base: 1 })).resolves.toEqual(before);
  });

  it("refuses a version that someone else has replaced", async () => {
    const target = await addSkill(mira, workspaceId, unique());
    const input = inputOf(await read(mira, target));
    await edit(jay, target, { body: "By Jay" });
    await expect(
      outcome(mira.call(api.skills.save, target, { ...input, body: "By Mira" })),
    ).resolves.toEqual(problem(409, "changed_elsewhere"));
    await expect(read(mira, target)).resolves.toMatchObject({ newest: { body: "By Jay" } });
  });

  it("refuses a folder that got too large with what stays in it", async () => {
    const target = await addSkill(mira, workspaceId, unique(), {
      files: { a: megabytes(5), b: megabytes(5), c: megabytes(5) },
    });
    const { newest } = await read(mira, target);
    const [status, body] = await outcome(
      mira.call(api.skills.save, target, {
        ...inputOf(await read(mira, target)),
        files: [
          ...newest.files.map(({ path }) => ({ path, content: null, isExecutable: false })),
          // SKILL.md does not fit beside it.
          { path: "d", content: base64(megabytes(5)), isExecutable: false },
        ],
      }),
    );
    expect(status).toBe(422);
    expect(body).toContain("The limit is 20000000");
    await expect(read(mira, target)).resolves.toMatchObject({ version: 1 });
  });

  it("restores an old version as a new one", async () => {
    const target = await addSkill(mira, workspaceId, unique(), { files: { "a.md": "Old" } });
    await edit(mira, target, { body: "Worse", files: [] });
    const old = { ...target, number: "1" };
    await expect(outcome(jay.call(api.skills.restore, old, { base: 1 }))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    const restored = await jay.ask(api.skills.restore, old, { base: 2 });
    expect(restored.newest).toMatchObject({
      number: 3,
      body: "Go",
      reason: "Restored version 1",
      by: "Jay",
    });
    await expect(textOf(jay, target, 3, "a.md")).resolves.toBe("Old");
    const versions = await jay.ask(api.skills.listVersions, target, null);
    expect(versions.map(({ number }) => number)).toEqual([3, 2, 1]);
  });
});

describe("a Mine skill", () => {
  it("is there for its owner only", async () => {
    const name = unique();
    const target = await addSkill(jay, workspaceId, name, { audience: mine });
    expect(await listed(jay, workspaceId)).toContain(name);
    expect(await listed(mira, workspaceId)).not.toContain(name);
    const old = { ...target, number: "1" };
    for (const refused of [
      mira.call(api.skills.read, target, null),
      mira.call(api.skills.listVersions, target, null),
      mira.call(api.skills.readVersion, old, null),
      mira.call(api.skills.zip, old, null),
      mira.call(api.skills.archive, target, null),
      mira.call(api.skills.shareWithTeam, target, null),
      mira.call(api.skills.copy, target, copyOf(name)),
    ]) {
      await expect(outcome(refused)).resolves.toEqual(problem(404, "not_found"));
    }
  });

  it("becomes a team skill when its owner says so, unless the name is taken", async () => {
    const name = unique();
    // Mira cannot see that Jay has one of this name.
    const his = await addSkill(jay, workspaceId, name, { audience: mine });
    const hers = await addSkill(mira, workspaceId, name);
    await expect(outcome(jay.call(api.skills.shareWithTeam, his, null))).resolves.toEqual(
      problem(409, "skill_exists"),
    );
    await mira.ask(api.skills.archive, hers, null);
    await expect(jay.ask(api.skills.shareWithTeam, his, null)).resolves.toMatchObject({
      isMine: false,
    });
    await expect(read(mira, his)).resolves.toMatchObject({ name, isMine: false });
  });

  it("is never on for a public agent, and never for every agent", async () => {
    const hers = await addSkill(mira, workspaceId, unique(), { audience: mine });
    const { skillId } = hers;
    const agentId = await addAgent(jay, workspaceId, null, [], "public");
    await expect(
      outcome(mira.call(api.skills.setForAgent, { ...hers, agentId }, { isOn: true })),
    ).resolves.toEqual(problem(409, "skill_gone"));
    await expect(
      outcome(
        mira.call(
          api.agents.create,
          { workspaceId, agentId: randomUUID() },
          {
            name: "Leaks",
            face: "🛟",
            instructions: "Help.",
            model: null,
            skillIds: [skillId],
            access: { kind: "public", reads: [], edits: [] },
          },
        ),
      ),
    ).resolves.toEqual(problem(409, "skill_gone"));
    const { newest, name, face } = await mira.ask(api.agents.read, { workspaceId, agentId }, null);
    await expect(
      outcome(
        mira.call(
          api.agents.save,
          { workspaceId, agentId },
          {
            ...newest,
            name,
            face,
            skillIds: [skillId],
            base: { version: newest.number, name, face },
          },
        ),
      ),
    ).resolves.toEqual(problem(409, "skill_gone"));
    await expect(outcome(mira.call(api.skills.setForAll, hers, { forAll: true }))).resolves.toEqual(
      problem(400, "invalid"),
    );
  });
});

describe("switching a skill on", () => {
  it("saves a version of the agent and keeps everything else in it", async () => {
    const target = await addSkill(mira, workspaceId, unique());
    const agentId = await addAgent(jay, workspaceId, null);
    const there = { ...target, agentId };
    const on = await jay.ask(api.skills.setForAgent, there, { isOn: true });
    expect(on.agents).toEqual([{ id: agentId, name: "Helper", face: "🛟" }]);
    await jay.ask(api.skills.setForAgent, there, { isOn: true });
    const agent = await jay.ask(api.agents.read, { workspaceId, agentId }, null);
    expect(agent.newest).toMatchObject({
      number: 2,
      instructions: "Help.",
      skillIds: [target.skillId],
    });
    const off = await jay.ask(api.skills.setForAgent, there, { isOn: false });
    expect(off.agents).toEqual([]);
    const versions = await jay.ask(api.agents.listVersions, { workspaceId, agentId }, null);
    expect(versions.map(({ skillIds }) => skillIds.length)).toEqual([0, 1, 0]);
    // On twice changed it only once.
    const { events } = await stored(workspaceId);
    const changes = events.filter(({ detail }) => JSON.stringify(detail).includes(agentId));
    expect(changes.map(({ kind, actorId }) => ({ kind, actorId }))).toEqual([
      { kind: "agent.created", actorId: jay.id },
      { kind: "agent.changed", actorId: jay.id },
      { kind: "agent.changed", actorId: jay.id },
    ]);
  });

  it("stops at the most an agent can have", async () => {
    const target = await addSkill(mira, workspaceId, unique());
    const agentId = await addAgent(mira, workspaceId, null);
    await unrestricted(
      (tx) => tx.$executeRaw`
        UPDATE "agent_version" SET "skill_ids" = ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 500))
        WHERE "agent_id" = ${agentId}::uuid`,
    );
    const [status, body] = await outcome(
      mira.call(api.skills.setForAgent, { ...target, agentId }, { isOn: true }),
    );
    expect(status).toBe(422);
    expect(body).toContain("at most 500 skills");
    const agent = await mira.ask(api.agents.read, { workspaceId, agentId }, null);
    expect(agent.newest).toMatchObject({ number: 1 });
  });

  it("is for those who can edit the agent, who else sees that it is on only with the agent", async () => {
    const target = await addSkill(mira, workspaceId, unique());
    const agentId = await addAgent(mira, workspaceId, null);
    await expect(
      outcome(jay.call(api.skills.setForAgent, { ...target, agentId }, { isOn: true })),
    ).resolves.toEqual(problem(404, "not_found"));
    await mira.ask(api.skills.setForAgent, { ...target, agentId }, { isOn: true });
    await expect(read(jay, target)).resolves.toMatchObject({ agents: [] });
  });

  it("keeps a skill of someone else that another editor cannot see", async () => {
    const his = await addSkill(jay, workspaceId, unique(), { audience: mine });
    const agentId = await addAgent(jay, workspaceId, null, [his.skillId]);
    const target = { workspaceId, agentId };
    const { newest, name, face } = await mira.ask(api.agents.read, target, null);
    expect(newest.skillIds).toEqual([his.skillId]);
    const saved = await mira.ask(api.agents.save, target, {
      ...newest,
      name,
      face,
      instructions: "Help more.",
      base: { version: newest.number, name, face },
    });
    expect(saved.newest).toMatchObject({ number: 2, skillIds: [his.skillId] });
  });
});

describe("an archived skill", () => {
  it("leaves every list, can still be read, and comes back", async () => {
    const name = unique();
    const target = await addSkill(mira, workspaceId, name);
    const agentId = await addAgent(mira, workspaceId, null, [target.skillId]);
    await jay.ask(api.skills.archive, target, null);
    await jay.ask(api.skills.archive, target, null);
    expect(await listed(mira, workspaceId)).not.toContain(name);
    await expect(read(mira, target)).resolves.toMatchObject({ isArchived: true });
    for (const refused of [
      mira.call(api.skills.save, target, inputOf(await read(mira, target))),
      mira.call(api.skills.restore, { ...target, number: "1" }, { base: 1 }),
      mira.call(api.skills.setForAll, target, { forAll: true }),
      mira.call(
        api.skills.setForAgent,
        { ...target, agentId: await addAgent(mira, workspaceId, null) },
        { isOn: true },
      ),
    ]) {
      await expect(outcome(refused)).resolves.toEqual(problem(409, "skill_gone"));
    }
    const back = await mira.ask(api.skills.unarchive, target, null);
    expect(back).toMatchObject({ isArchived: false, agents: [{ id: agentId }] });
    expect(await listed(jay, workspaceId)).toContain(name);
    const { events } = await stored(workspaceId);
    const about = events.filter(({ detail }) => JSON.stringify(detail).includes(target.skillId));
    expect(about.map(({ kind, actorId }) => [kind, actorId])).toEqual([
      ["skill.archived", jay.id],
      ["skill.unarchived", mira.id],
    ]);
  });
});

it("copies a skill with its files under a new name", async () => {
  const name = unique();
  const target = await addSkill(mira, workspaceId, name, { files: { "a.md": "A" } });
  const id = randomUUID();
  const input = { id, name: name + "-2", audience: mine, version: 1 };
  // The copy is of what Jay had on his screen.
  await edit(mira, target, { body: "Newer", files: [] });
  const copy = await jay.ask(api.skills.copy, target, input);
  expect(copy).toMatchObject({
    id,
    isMine: true,
    source: { kind: "written" },
    newest: { number: 1, body: "Go", reason: `Copied from ${name}, version 1` },
  });
  await expect(jay.ask(api.skills.copy, target, input)).resolves.toEqual(copy);
  for (const change of [{ name: name + "-3" }, { audience: team }, { version: 2 }]) {
    await expect(
      outcome(jay.call(api.skills.copy, target, { ...input, ...change })),
    ).resolves.toEqual(problem(409, "already_created"));
  }
  await expect(textOf(jay, { workspaceId, skillId: id }, 1, "a.md")).resolves.toBe("A");
});

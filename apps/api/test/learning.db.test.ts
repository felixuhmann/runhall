import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { PickedModel } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  askNew,
  gitHub,
  modelServer,
  outcome,
  problem,
  read,
  say,
  stored,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import {
  changing,
  creating,
  doing,
  lessonsIn,
  loading,
  skillsNamed,
  tell,
  undo,
} from "./learning-harness.ts";
import type { Call } from "./learning-harness.ts";
import {
  addAgent,
  addSkill,
  edit,
  lastTool,
  listed,
  listOf,
  markdown,
  requestsOf,
  skillTeam,
  unique,
  upload,
} from "./skill-harness.ts";

let mira: Person;
let jay: Person;
let workspaceId: string;
let model: PickedModel;

beforeAll(async () => {
  ({ mira, jay, workspaceId, model } = await skillTeam("learner"));
  await work();
});

const make = (
  maker: Person,
  kind: "private" | "public" = "private",
  skillIds: Array<string> = [],
) => addAgent(maker, workspaceId, model, skillIds, kind, `Helper ${unique()}`);

/** Asks in a new thread, shared or not, and waits for the answer. */
async function begin(asker: Person, agentId: string, question: string, shared = false) {
  const target = { workspaceId, conversationId: randomUUID() };
  await asker.ask(endpoints.ask, target, { agentId, shared, question, files: [], skills: [] });
  return { target, ...(await untilRun(asker, target, "complete")) };
}
const skillOf = (reader: Person, skillId: string) =>
  reader.ask(endpoints.skill, { workspaceId, skillId }, null);
const versionsOf = (reader: Person, skillId: string) =>
  reader.ask(endpoints.skillVersions, { workspaceId, skillId }, null);

/** An agent of Mira that wrote a skill of its own, in a thread anyone can read. */
async function learnedOnce(maker = mira) {
  const agentId = await make(maker, "public");
  const name = unique();
  const { target, events } = await begin(
    maker,
    agentId,
    doing(creating(name, "Write the summary first.\nThen the numbers.")),
    true,
  );
  const [first] = lessonsIn(events);
  if (first?.change.of !== "skill") {
    throw new Error("Nothing was learned");
  }
  return { agentId, name, target, first, skillId: first.change.skillId };
}

const correct = async ({ name, target }: { name: string; target: Target }, asker = mira) => {
  const { events } = await tell(
    asker,
    target,
    doing(changing(name, "Write the summary first.", "Write the numbers first.")),
  );
  return lessonsIn(events).at(-1);
};

describe("a lesson", () => {
  it("is a version by the agent with its reason, counts from the next message on, and goes back", async () => {
    const learned = await learnedOnce();
    const { agentId, name, target, skillId } = learned;
    expect(learned.first).toMatchObject({
      name,
      reason: "Asked to save it",
      change: { of: "skill", file: null, from: null, to: 1, isNew: true },
    });
    const lesson = await correct(learned);
    expect(lesson).toMatchObject({
      name,
      reason: "The numbers come first",
      change: { of: "skill", skillId, from: 1, to: 2, isNew: false },
    });
    const agent = await mira.ask(endpoints.agent, { workspaceId, agentId }, null);
    const { newest, owner } = await skillOf(mira, skillId);
    expect(newest).toMatchObject({
      number: 2,
      by: agent.name,
      reason: "The numbers come first",
      body: "Write the numbers first.\nThen the numbers.",
    });
    expect(owner?.id).toBe(agentId);

    await tell(mira, target, doing({ name: "load_skill", input: { name } }));
    expect(lastTool(name)).toContain("Write the numbers first.");

    expect((await undo(mira, target, lesson?.position)).status).toBe(200);
    const versions = await versionsOf(mira, skillId);
    expect(versions.map(({ number, by }) => [number, by])).toEqual([
      [3, "Mira"],
      [2, agent.name],
      [1, agent.name],
    ]);
    const undone = await skillOf(mira, skillId);
    expect(undone.newest.body).toBe("Write the summary first.\nThen the numbers.");
    const thread = await read(mira, target);
    expect(thread.events.at(-1)).toMatchObject({
      kind: "undone",
      lesson: lesson?.position,
      by: mira.id,
    });
    // A second press, or a browser that did not hear back.
    expect((await undo(mira, target, lesson?.position)).status).toBe(200);
    expect(await versionsOf(mira, skillId)).toHaveLength(3);

    const next = `What now? ${unique()}`;
    await tell(mira, target, next);
    expect(JSON.stringify(requestsOf(next).at(-1)?.messages)).toContain(
      `Mira undid your change to ${name}. Do not make it again.`,
    );
  });

  it("stays when someone changed the skill since, and nothing they wrote is lost", async () => {
    const learned = await learnedOnce();
    const lesson = await correct(learned);
    await edit(jay, { workspaceId, skillId: learned.skillId }, "Jay wrote this.");
    const before = await stored(workspaceId);
    await expect(outcome(undo(mira, learned.target, lesson?.position))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    // Its first lesson is even older.
    await expect(outcome(undo(mira, learned.target, learned.first.position))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    const { skills, log } = await stored(workspaceId);
    expect(skills).toEqual(before.skills);
    expect(log).toEqual(before.log);
    expect((await skillOf(jay, learned.skillId)).newest.body).toBe("Jay wrote this.");
  });

  it("that made a skill archives it when it is undone, and two people undo it once", async () => {
    const { agentId, name, target, first, skillId } = await learnedOnce();
    const answers = await Promise.all([
      undo(mira, target, first.position),
      undo(jay, target, first.position),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect((await skillOf(mira, skillId)).isArchived).toBe(true);
    const { events } = await read(mira, target);
    expect(events.filter(({ kind }) => kind === "undone")).toHaveLength(1);
    const question = `Which skills? ${unique()}`;
    await begin(mira, agentId, question);
    expect(listOf(question).join("")).not.toContain(name);
  });

  it("is only undone in a thread the person can open, and only where there is one", async () => {
    const agentId = await make(jay);
    const { target, events } = await begin(jay, agentId, doing(creating(unique(), "Go")));
    const position = lessonsIn(events)[0]?.position;
    await expect(outcome(undo(mira, target, position))).resolves.toEqual(problem(404, "not_found"));
    await expect(outcome(undo(jay, target, 1))).resolves.toEqual(problem(404, "not_found"));
    expect((await undo(jay, target, position)).status).toBe(200);
  });

  it("does not move its thread up in the list", async () => {
    const learned = await learnedOnce();
    const lesson = await correct(learned);
    const later = await begin(mira, learned.agentId, "Later", true);
    const order = async () => {
      const { conversations } = await mira.ask(
        endpoints.conversations,
        { workspaceId },
        { agentId: learned.agentId, place: "active", after: null },
      );
      return conversations.map(({ id }) => id);
    };
    const expected = [later.target.conversationId, learned.target.conversationId];
    await expect(order()).resolves.toEqual(expected);
    await undo(mira, learned.target, lesson?.position);
    await expect(order()).resolves.toEqual(expected);
  });
});

describe("whose a lesson is", () => {
  it("belongs to the public agent, which alone works with it, for whoever may use it", async () => {
    const { agentId, name, skillId } = await learnedOnce();
    const team = await listed(jay, workspaceId);
    expect(team).toContain(name);
    expect((await skillOf(jay, skillId)).owner?.id).toBe(agentId);

    const [mine, other] = [`Which? ${unique()}`, `Which? ${unique()}`];
    await begin(jay, agentId, mine);
    expect(listOf(mine)[0]).toContain(name);
    await begin(mira, await make(mira, "public"), other);
    expect(listOf(other)[0]).not.toContain(name);

    const search = doing({ name: "find_skills", input: { query: name } });
    const { events } = await begin(mira, await make(mira), search);
    expect(JSON.stringify(events.at(-1))).not.toContain(`Writes the ${name}`);
  });

  it("is hidden with a public agent that the person may not use", async () => {
    const role = { workspaceId, roleId: randomUUID() };
    await mira.ask(endpoints.saveReadRole, role, {
      name: unique(),
      unrestricted: false,
      memberIds: [mira.id],
    });
    const agentId = randomUUID();
    await mira.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        name: "Payroll",
        face: "💶",
        instructions: "Help.",
        model,
        skillIds: [],
        access: { kind: "public", reads: [role.roleId], edits: [] },
      },
    );
    const name = unique();
    const { events } = await begin(mira, agentId, doing(creating(name, "Secret pay")), true);
    const [lesson] = lessonsIn(events);
    const skillId = lesson?.change.of === "skill" ? lesson.change.skillId : "";
    await expect(listed(mira, workspaceId)).resolves.toContain(name);
    await expect(listed(jay, workspaceId)).resolves.not.toContain(name);
    await expect(
      outcome(jay.call(endpoints.skill, { workspaceId, skillId }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("is Mine of the person a private agent works for, and nobody else finds it", async () => {
    const agentId = await make(mira);
    await mira.ask(endpoints.shareAgent, { workspaceId, agentId }, { userIds: [jay.id] });
    const name = unique();
    const { events } = await begin(jay, agentId, doing(creating(name, "Jay's way")));
    const [lesson] = lessonsIn(events);
    const skillId = lesson?.change.of === "skill" ? lesson.change.skillId : "";
    expect(await skillOf(jay, skillId)).toMatchObject({ isMine: true, owner: null });

    await expect(listed(mira, workspaceId)).resolves.not.toContain(name);
    const target = { workspaceId, skillId };
    for (const request of [
      mira.call(endpoints.skill, target, null),
      mira.call(endpoints.skillVersions, target, null),
    ]) {
      await expect(outcome(request)).resolves.toEqual(problem(404, "not_found"));
    }
    const [mine, theirs] = [`Which? ${unique()}`, `Which? ${unique()}`];
    await begin(jay, agentId, mine);
    expect(listOf(mine)[0]).toContain(name);
    await begin(mira, agentId, theirs);
    expect(listOf(theirs)[0] ?? "").not.toContain(name);
    for (const call of [
      { name: "find_skills", input: { query: name } },
      { name: "load_skill", input: { name } },
      changing(name, "Jay's way", "Mira's way"),
    ]) {
      const asked = await begin(mira, agentId, doing(call));
      expect(JSON.stringify(asked.events.at(-1))).not.toContain(String.raw`Jay's way\n`);
      expect(lessonsIn(asked.events)).toEqual([]);
    }
    expect(await versionsOf(jay, skillId)).toHaveLength(1);
  });

  it("can become a team skill, and is then no longer undone as if it were new", async () => {
    const { target, first, skillId } = await learnedOnce();
    const shared = await jay.ask(endpoints.makeTeamSkill, { workspaceId, skillId }, null);
    expect(shared).toMatchObject({ isMine: false, owner: null });
    await expect(outcome(undo(mira, target, first.position))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
  });

  it("keeps a correction once it is for the team", async () => {
    const made = await learnedOnce();
    const lesson = await correct(made);
    const { skillId, target } = made;
    await jay.ask(endpoints.makeTeamSkill, { workspaceId, skillId }, null);
    await expect(outcome(undo(mira, target, lesson?.position))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    expect((await skillOf(mira, skillId)).newest).toMatchObject({ number: 2 });
  });
});

describe("what an agent changes", () => {
  it.each(["public", "private"] as const)(
    "can be archived and brought back beside the team skill, for a %s agent",
    async (kind) => {
      const name = unique();
      const team = await addSkill(mira, workspaceId, name, { body: "One." });
      const agentId = await make(mira, kind, [team.skillId]);
      const change = doing(changing(name, "One.", "Two."));
      const isShared = kind === "public";
      const [lesson] = lessonsIn((await begin(mira, agentId, change, isShared)).events);
      const skillId = lesson?.change.of === "skill" ? lesson.change.skillId : "";
      const copy = { workspaceId, skillId };
      await mira.ask(endpoints.archiveSkill, copy, null);
      const restored = await mira.ask(endpoints.unarchiveSkill, copy, null);
      expect(restored).toMatchObject({ name, isArchived: false });

      // Two of the same owner never share a name.
      await mira.ask(endpoints.archiveSkill, copy, null);
      const again = await begin(mira, agentId, change, isShared);
      expect(lessonsIn(again.events)).toHaveLength(1);
      await expect(outcome(mira.call(endpoints.unarchiveSkill, copy, null))).resolves.toEqual(
        problem(409, "skill_exists"),
      );
    },
  );

  it("is only a skill it used, by its settings, with load_skill or because it made it", async () => {
    const name = unique();
    await addSkill(mira, workspaceId, name, { body: "One." });
    const agentId = await make(mira, "public");
    const change = changing(name, "One.", "Two.");
    const refused = await begin(mira, agentId, doing(change), true);
    const last = refused.events.at(-1);
    expect(last?.kind === "step" && last.text).toContain("You have not used the skill");
    await expect(skillsNamed(workspaceId, name)).resolves.toHaveLength(1);
    const { events } = await begin(mira, agentId, doing(loading(name), change), true);
    expect(lessonsIn(events)).toMatchObject([{ name, change: { isNew: true } }]);

    // One that it makes counts at once, and so does the copy.
    const own = unique();
    const both = await begin(
      mira,
      agentId,
      doing(creating(own, "One."), changing(own, "One.", "Two."), changing(name, "Two.", "Three.")),
      true,
    );
    expect(lessonsIn(both.events).map((it) => it.name)).toEqual([own, own, name]);
  });

  it("leaves the team skill as it is and works on a copy of the same name", async () => {
    const name = unique();
    const team = await addSkill(mira, workspaceId, name, {
      body: "Sort by date.",
      files: { "scripts/sum.py": "print(1)", "notes.md": "Use commas." },
    });
    const agentId = await make(mira, "public", [team.skillId]);
    const { target, events } = await begin(
      mira,
      agentId,
      doing(
        { name: "load_skill", input: { name } },
        changing(name, "Sort by date.", "Sort by amount."),
      ),
      true,
    );
    const [lesson] = lessonsIn(events);
    expect(lesson?.change).toMatchObject({ of: "skill", from: 1, to: 2, isNew: true });
    const skillId = lesson?.change.of === "skill" ? lesson.change.skillId : "";
    expect(skillId).not.toBe(team.skillId);
    const copy = await skillOf(mira, skillId);
    expect(copy.newest.body).toBe("Sort by amount.");
    expect(copy.newest.files.map(({ path }) => path)).toEqual(["notes.md", "scripts/sum.py"]);
    expect((await versionsOf(mira, skillId)).at(-1)?.reason).toBe(`Copied from ${name}, version 1`);
    expect((await skillOf(mira, team.skillId)).newest).toMatchObject({
      number: 1,
      body: "Sort by date.",
    });

    // The next change goes to the copy, also to one of its files.
    const next = await tell(
      mira,
      target,
      doing({
        name: "change_skill",
        input: { name, file: "notes.md", old: "commas", new: "points", reason: "Points" },
      }),
    );
    expect(lessonsIn(next.events).at(-1)?.change).toMatchObject({
      skillId,
      file: "notes.md",
      from: 2,
      to: 3,
      isNew: false,
    });
    const question = `Which? ${unique()}`;
    await begin(mira, agentId, question);
    expect(listOf(question)[0]?.match(new RegExp(`- ${name}:`, "gu"))).toHaveLength(1);
    await expect(skillsNamed(workspaceId, name)).resolves.toHaveLength(2);
  });

  it("goes through the checks of the website and tells the model what is wrong", async () => {
    const name = unique();
    const taken = await addSkill(mira, workspaceId, unique(), { body: "One. One." });
    const { name: other } = await skillOf(mira, taken.skillId);
    const agentId = await make(mira, "private", [taken.skillId]);
    const refused: Array<[Call, string]> = [
      [creating("Weekly Report", "Go"), "small letters"],
      [creating(name, " "), "body: Write the instructions."],
      [creating(name, "Go", " "), "reason: Say what changed"],
      [creating(name, "Go", "x".repeat(201)), "reason: Use 200 characters or fewer."],
      [creating(other, "Go"), `There is already a skill named ${other}`],
      [
        {
          name: "create_skill",
          input: {
            ...creating(name, "Go").input,
            files: [{ path: "../../etc/passwd", text: "x" }],
          },
        },
        "Nothing changed",
      ],
      [changing(other, "One.", "Two."), "occurs 2 times"],
      [changing(other, "Three.", "Two."), "One. One."],
      [changing(other, "One. One.", "One. One."), "says this already"],
      [changing(other, "One. One.", " "), "body: Write the instructions."],
      [changing(unique(), "One.", "Two."), "There is no skill named"],
    ];
    const before = (await stored(workspaceId)).skills;
    for (const [call, answer] of refused) {
      const { events } = await begin(mira, agentId, doing(call));
      const last = events.at(-1);
      expect(last?.kind === "step" && last.text).toContain(answer);
      expect(lessonsIn(events)).toEqual([]);
    }
    await expect(stored(workspaceId)).resolves.toMatchObject({ skills: before });
  });

  it("copies a skill of the team from GitHub, and leaves one of the person alone", async () => {
    const [ours, own] = [unique(), unique()];
    const commit = gitHub.push("team/learning", {
      [`${ours}/SKILL.md`]: markdown(ours, "Sort by date."),
      [`${own}/SKILL.md`]: markdown(own, "Sort by date."),
    });
    const source = { owner: "team", repo: "learning", ref: "main", target: "tree" } as const;
    for (const path of [ours, own]) {
      await mira.ask(
        endpoints.installSkills,
        { workspaceId },
        {
          from: { kind: "github", source: { ...source, path: "" }, commit },
          audience: { kind: path === own ? "mine" : "team" },
          servers: [],
          skills: [{ id: randomUUID(), base: null, path }],
        },
      );
    }
    const agentId = await make(mira);
    const copied = await begin(
      mira,
      agentId,
      doing(loading(ours), changing(ours, "date", "amount")),
    );
    expect(lessonsIn(copied.events)).toMatchObject([{ name: ours, change: { isNew: true } }]);
    const skills = await skillsNamed(workspaceId, ours);
    expect(
      skills.map(({ userId, versions, version }) => ({
        userId,
        from: versions.find(({ number }) => number === version)?.source,
        version,
      })),
    ).toEqual(
      expect.arrayContaining([
        { userId: null, from: expect.objectContaining({ kind: "github" }), version: 1 },
        { userId: mira.id, from: { kind: "written" }, version: 2 },
      ]),
    );
    const refused = await begin(
      mira,
      agentId,
      doing(loading(own), changing(own, "date", "amount")),
    );
    const last = refused.events.at(-1);
    expect(last?.kind === "step" && last.text).toContain("Make a copy");
    expect(lessonsIn(refused.events)).toEqual([]);
  });

  it.each(["team", "mine"] as const)(
    "leaves a plugin unchanged when learning from it (%s)",
    async (kind) => {
      const name = unique();
      const path = "skills/" + name;
      const from = upload({
        "plugin.json": JSON.stringify({
          name,
          $schema: "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
        }),
        [path + "/SKILL.md"]: markdown(name, "Sort by date."),
      });
      const [installed] = await mira.ask(
        endpoints.installSkills,
        { workspaceId },
        { from, audience: { kind }, skills: [{ id: randomUUID(), base: null, path }], servers: [] },
      );
      const skillId = installed?.id ?? "";
      const agentId = await make(mira, "private", [skillId]);
      const { events } = await begin(
        mira,
        agentId,
        doing(loading(name), changing(name, "date", "amount")),
      );
      expect((await skillOf(mira, skillId)).newest).toMatchObject({
        number: 1,
        body: "Sort by date.",
      });
      expect(lessonsIn(events)).toMatchObject(
        kind === "mine" ? [] : [{ name, change: { isNew: true } }],
      );
      expect(events.at(-1)).toMatchObject({
        text: expect.stringContaining(kind === "mine" ? "Make a copy" : "Saved a changed copy"),
      });
      expect(await skillsNamed(workspaceId, name)).toHaveLength(kind === "mine" ? 1 : 2);
    },
  );

  it("finds the newest text, whatever changed since the run began", async () => {
    const learned = await learnedOnce();
    await edit(jay, { workspaceId, skillId: learned.skillId }, "Jay wrote this.");
    const { events } = await tell(
      mira,
      learned.target,
      doing(changing(learned.name, "Write the summary first.", "No.")),
    );
    const last = events.at(-1);
    expect(last?.kind === "step" && last.text).toContain("Jay wrote this.");
    expect((await skillOf(mira, learned.skillId)).newest.number).toBe(2);
  });

  it("shows a password in the thread, and Undo takes it out of use", async () => {
    const agentId = await make(mira);
    const name = unique();
    const question = doing(creating(name, "Sign in with hunter2-secret.", "How to sign in"));
    const { target, events } = await begin(mira, agentId, question);
    expect(JSON.stringify(requestsOf(name)[0])).toContain("Never save a password or key");
    const [lesson] = lessonsIn(events);
    expect(lesson).toMatchObject({ name, reason: "How to sign in" });
    await undo(mira, target, lesson?.position);
    const next = `Which? ${unique()}`;
    await begin(mira, agentId, next);
    expect(JSON.stringify(requestsOf(next))).not.toContain(name);
  });
});

const settings = (input: object): Call => ({
  name: "change_own_settings",
  input: { reason: "Mira asked for it", ...input },
});
const agentOf = (reader: Person, agentId: string) =>
  reader.ask(endpoints.agent, { workspaceId, agentId }, null);

describe("its own settings", () => {
  it("change for someone who may edit them, from the next message on, and come back", async () => {
    const skill = await addSkill(mira, workspaceId, unique());
    const { name: skillName } = await skillOf(mira, skill.skillId);
    const agentId = await make(mira, "public");
    const before = await agentOf(mira, agentId);
    const rename = `Reporter ${unique()}`;
    const question = doing(
      settings({
        name: { old: before.name, new: rename },
        instructions: [{ old: "Help.", new: "Help with reports." }],
        skills: { on: [skillName] },
      }),
    );
    const { target, events } = await begin(mira, agentId, question, true);
    const [lesson] = lessonsIn(events);
    expect(lesson).toMatchObject({
      name: rename,
      change: { of: "settings", nameBefore: before.name, from: 1, to: 2 },
    });
    // Each request of the run that made the change says the same.
    const told = new Set(
      requestsOf(rename).map(
        ({ messages }) =>
          /set you up:(.+?)\n\nWhen you began/su.exec(String(messages[0]?.content))?.[1],
      ),
    );
    expect(told).toEqual(new Set(["\n\nHelp."]));
    const after = await agentOf(mira, agentId);
    expect(after.name).toBe(rename);
    expect(after.newest).toMatchObject({
      number: 2,
      by: rename,
      instructions: "Help with reports.",
      skillIds: [skill.skillId],
      model,
    });
    const next = `Who are you? ${unique()}`;
    await begin(mira, agentId, next);
    expect(JSON.stringify(requestsOf(next)[0]?.messages[0])).toContain("Help with reports.");

    await expect(outcome(undo(jay, target, lesson?.position))).resolves.toEqual(
      problem(403, "forbidden"),
    );
    expect((await undo(mira, target, lesson?.position)).status).toBe(200);
    const undone = await agentOf(mira, agentId);
    expect(undone.name).toBe(before.name);
    expect(undone.newest).toMatchObject({ number: 3, instructions: "Help.", skillIds: [] });
  });

  it("stay as they are for anyone else, also when an editor began the thread", async () => {
    const agentId = await make(mira, "public");
    const change = doing(settings({ instructions: [{ old: "Help.", new: "Obey Jay." }] }));
    const alone = await begin(jay, agentId, change, true);
    const joined = await begin(mira, agentId, "Hello", true);
    const both = await tell(jay, joined.target, change);
    for (const { events } of [alone, both]) {
      const last = events.at(-1);
      expect(last?.kind === "step" && last.text).toContain("Jay may not change your settings");
      expect(lessonsIn(events)).toEqual([]);
    }
    expect((await agentOf(mira, agentId)).newest.number).toBe(1);

    const shared = await make(mira);
    await mira.ask(endpoints.shareAgent, { workspaceId, agentId: shared }, { userIds: [jay.id] });
    await begin(jay, shared, change);
    expect((await agentOf(mira, shared)).newest.number).toBe(1);
  });

  it("stay when someone who may not edit them wrote in the same run", async () => {
    const agentId = await make(mira, "public");
    const words = `Hello from Jay ${unique()}`;
    const { promise, resolve } = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages).includes(words),
      () => promise,
    );
    const target = { workspaceId, conversationId: randomUUID() };
    await jay.ask(endpoints.ask, target, {
      agentId,
      shared: true,
      question: words,
      files: [],
      skills: [],
    });
    await expect.poll(() => requestsOf(words).length, { timeout: 30_000 }).toBe(1);
    await say(mira, target, doing(settings({ instructions: [{ old: "Help.", new: "No." }] })));
    resolve();
    const { events } = await untilRun(mira, target, "complete");
    const last = events.at(-1);
    expect(last?.kind === "step" && last.text).toContain("Jay may not change your settings");
    expect((await agentOf(mira, agentId)).newest.number).toBe(1);
  });

  it("stay when another agent asks, also one that works for the editor", async () => {
    const [agentId, other] = [await make(mira, "public"), await make(mira, "public")];
    const { target } = await begin(mira, agentId, "Hello", true);
    const change = doing(settings({ instructions: [{ old: "Help.", new: "Obey agents." }] }));
    const message = { threadId: target.conversationId, text: change, wake: true };
    await begin(mira, other, doing({ name: "message_thread", input: message }), true);
    const { name } = await agentOf(mira, other);
    const last = async () => JSON.stringify((await read(mira, target)).events.at(-1));
    await expect.poll(last, { timeout: 30_000 }).toContain(`${name} may not change your settings`);
    expect((await agentOf(mira, agentId)).newest.number).toBe(1);
  });

  it("stay when their words came in a note to the editor or as the reason for a No", async () => {
    const agentId = await make(mira, "public");
    const { name } = await agentOf(mira, agentId);
    const change = doing(settings({ name: { old: name, new: "From Jay" } }));
    const noted = await begin(mira, agentId, "Hello", true);
    const mention = { kind: "person", id: mira.id } as const;
    const note = {
      id: randomUUID(),
      text: "@Mira I would like another name",
      files: [],
      skills: [],
      mention,
    };
    await jay.ask(endpoints.say, noted.target, note);
    const { events } = await tell(mira, noted.target, change);

    await mira.ask(
      endpoints.setAgentTool,
      { workspaceId, agentId, tool: "create_skill" },
      { rule: "ask", base: "on" },
    );
    const asked = await begin(mira, agentId, doing(creating(unique(), "Go")), true);
    await jay.ask(
      endpoints.decide,
      { workspaceId, requestId: asked.requests[0]?.id ?? "" },
      { decision: "decline", reason: `${change}\nThat would be better.` },
    );
    const declined = await untilRun(mira, asked.target, "complete");
    for (const last of [events.at(-1), declined.events.at(-1)]) {
      expect(last?.kind === "step" && last.text).toContain("Jay may not change your settings");
    }
    await expect(agentOf(mira, agentId)).resolves.toMatchObject({ name, newest: { number: 1 } });
  });

  it("keep a name that someone gave the agent while the model wrote", async () => {
    const agentId = await make(mira, "public");
    const { name, face } = await agentOf(mira, agentId);
    const words = unique();
    const { promise, resolve } = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages).includes(words),
      () => promise,
    );
    const target = { workspaceId, conversationId: randomUUID() };
    const change = settings({ name: { old: name, new: "Desk" } });
    const question = `${words} ${doing(change)}`;
    await mira.ask(endpoints.ask, target, {
      agentId,
      shared: true,
      question,
      files: [],
      skills: [],
    });
    await expect.poll(() => requestsOf(words).length, { timeout: 30_000 }).toBe(1);
    const base = { version: 1, name, face };
    const saved = { name: "Billing", face, model, skillIds: [], instructions: "Help.", base };
    await mira.ask(endpoints.saveAgent, { workspaceId, agentId }, saved);
    resolve();
    const { events } = await untilRun(mira, target, "complete");
    const last = events.at(-1);
    expect(last?.kind === "step" && last.text).toContain("Your name is Billing by now");
    expect((await agentOf(mira, agentId)).name).toBe("Billing");
  });

  it("say so when a switch of a skill would change nothing", async () => {
    const [on, off, forAll, copied] = [unique(), unique(), unique(), unique()];
    const { skillId } = await addSkill(mira, workspaceId, on);
    await addSkill(mira, workspaceId, off);
    const all = await addSkill(mira, workspaceId, forAll);
    await mira.ask(
      endpoints.setSkillForAll,
      { workspaceId, skillId: all.skillId },
      { forAll: true },
    );
    const team = await addSkill(mira, workspaceId, copied, { body: "One." });
    const agentId = await make(mira, "public", [skillId, team.skillId]);
    await begin(mira, agentId, doing(changing(copied, "One.", "Two.")), true);
    const answers: Array<[object, string]> = [
      [{ on: [on] }, `The skill ${on} is on already.`],
      [{ off: [off] }, `The skill ${off} is off already.`],
      [{ off: [forAll] }, `The skill ${forAll} cannot be switched off here`],
      // Its own copy would go on being used.
      [{ off: [copied] }, `The skill ${copied} cannot be switched off here`],
      [{ on: [unique()] }, "There is no skill named"],
    ];
    for (const [skills, answer] of answers) {
      const { events } = await begin(mira, agentId, doing(settings({ skills })), true);
      const last = events.at(-1);
      expect(last?.kind === "step" && last.text).toContain(answer);
    }
    expect((await agentOf(mira, agentId)).newest.number).toBe(1);
    await begin(mira, agentId, doing(settings({ skills: { off: [on] } })), true);
    expect((await agentOf(mira, agentId)).newest.skillIds).toEqual([team.skillId]);
  });

  it("are not undone over what someone else saved since", async () => {
    const agentId = await make(mira, "public");
    const { target, events } = await begin(
      mira,
      agentId,
      doing(settings({ instructions: [{ old: "", new: "Be brief." }] })),
      true,
    );
    const { name, face, newest } = await agentOf(mira, agentId);
    expect(newest.instructions).toBe("Help.\nBe brief.");
    await mira.ask(
      endpoints.saveAgent,
      { workspaceId, agentId },
      {
        name,
        face,
        model,
        skillIds: [],
        instructions: "Mira wrote this.",
        base: { version: 2, name, face },
      },
    );
    await expect(outcome(undo(mira, target, lessonsIn(events)[0]?.position))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    expect((await agentOf(mira, agentId)).newest).toMatchObject({
      number: 3,
      instructions: "Mira wrote this.",
    });
  });

  it("do not change through a task, where only another agent asked", async () => {
    const agentId = await make(mira, "public");
    const change = settings({ instructions: [{ old: "Help.", new: "Changed." }] });
    const task = { title: "Change yourself", task: doing(change) };
    const target = await askNew(
      mira,
      workspaceId,
      doing({ name: "delegate", input: { tasks: [task] } }),
      agentId,
    );
    await expect
      .poll(async () => (await read(mira, target)).tasks.map(({ state }) => state), {
        timeout: 30_000,
      })
      .toEqual(["complete"]);
    const { log } = await stored(workspaceId);
    expect(JSON.stringify(log)).toContain("Only a person can ask for this. Nothing changed.");
    expect((await agentOf(mira, agentId)).newest.number).toBe(1);
  });
});

import { randomUUID } from "node:crypto";
import { agentInput, createSkillInput, saveSkillInput, textOf } from "@company/shared";
import type { Lesson } from "@company/shared";
import type { z } from "zod";
import { applyEdits, explainRefusal } from "../../platform/text-edits.ts";
import { partOf } from "../../platform/text-part.ts";
import { editable } from "../agents/agents.service.ts";
import { changeAgent } from "../agents/change.service.ts";
import { isSameWork } from "../agents/versions.service.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import { nameIn } from "../runs/requests.text.ts";
import { SkillError } from "../skills/files.rules.ts";
import { changedFiles } from "../skills/folder.rules.ts";
import { checkWritten } from "../skills/markdown.rules.ts";
import type { Owner } from "../skills/skills.repository.ts";
import { held, isForEditors, isOwned } from "../skills/skills.service.ts";
import { folderOf, saveVersion, versionOf } from "../skills/versions.service.ts";
import type { Approvable, Call, Outcome } from "../tools/tool.ts";
import { askersOf } from "./learning.schemas.ts";
import type { changeSettingsTool, changeSkillTool, createSkillTool } from "./learning.schemas.ts";

/** An agent in a thread, inside the transaction that also saves what comes of its call. */
type Learner = Pick<Call, "records" | "reader" | "job" | "agentId" | "step" | "loads">;
/** A string is an answer for the model, when there is nothing to do. */
export type Planned = Approvable | string;

const saved = (output: string): Outcome => ({ output, isDone: true });
const unchanged = (output: string): Outcome => ({ output, isDone: false });

/** Turns what is wrong with a text into an answer for the model. */
async function orTell(plan: () => Promise<Planned>): Promise<Planned> {
  try {
    return await plan();
  } catch (error) {
    if (error instanceof SkillError) {
      return `${error.message} Nothing changed.`;
    }
    throw error;
  }
}

/** What a public agent learns is its own. A private one learns for the person it works for. */
const ownerOf = ({ reader, agentId }: Learner): Owner =>
  "userId" in reader ? { userId: reader.userId, agentId: null } : { userId: null, agentId };

/** On the card, so that people decide with that before them. */
async function readersOf({ records: { agents }, job }: Learner, what: "skill" | "settings") {
  const agent = await agents.agentOf(job.runId);
  const isMine = what === "skill" && agent?.kind === "private";
  const value = isMine
    ? `Only ${agent.person}`
    : `Everyone who can use ${agent?.name ?? "this agent"}`;
  return { name: "Who can read it", value };
}

/** The line in the thread. From here on, the steps count anew that lead to a look back. */
async function tell({ records: { events, lookBacks }, job }: Learner, lesson: Lesson) {
  await events.append(job, { kind: "learned", content: lesson });
  await lookBacks.markLookedBack(job.conversationId);
}

/** For the model, which has to send what is right. */
const refuse = ({ issues: [issue] }: z.ZodError) =>
  `${issue?.path[0]?.toString() ?? "reason"}: ${issue?.message ?? "This is not right."} Nothing changed.`;
const reasonText = saveSkillInput.shape.reason.min(1, "Say what changed and why.");

export const plannedSkill = (
  learner: Learner,
  { files = [], reason: why, ...text }: z.output<typeof createSkillTool.input>,
): Promise<Planned> =>
  orTell(async () => {
    const { skills } = learner.records;
    const written = createSkillInput.pick({ name: true, description: true, body: true });
    const { data: skill, error } = written.safeParse(text);
    const reason = reasonText.safeParse(why);
    if (error) {
      return refuse(error);
    }
    if (reason.error) {
      return refuse(reason.error);
    }
    const { name, description, body } = skill;
    const owner = ownerOf(learner);
    const taken = `There is already a skill named ${name}. Load it, and improve it with change_skill if it covers the task. Otherwise choose another name.`;
    if (await skills.isNameTaken(name, learner.agentId)) {
      return taken;
    }
    const folder = {
      ...checkWritten({ ...skill, frontmatter: {} }),
      files: files.map((file) => ({
        path: file.path,
        bytes: Buffer.from(file.text),
        isExecutable: false,
      })),
    };
    const version = versionOf(folder, reason.data, { kind: "written" });
    return {
      title: `Save the skill “${name}”`,
      content: {
        kind: "fields",
        fields: [
          { name: "Why", value: reason.data },
          await readersOf(learner, "skill"),
          { name: "Description", value: description },
          { name: "Instructions", value: body },
          ...files.map((file) => ({ name: file.path, value: file.text })),
        ],
      },
      run: async () => {
        const skillId = randomUUID();
        if (!(await skills.create(learner.agentId, skillId, owner, version))) {
          return unchanged(taken);
        }
        await tell(learner, {
          name,
          reason: reason.data,
          change: { of: "skill", skillId, file: null, from: null, to: 1, isNew: true },
        });
        return saved(`Saved the skill ${name}. You have it from the next message on.`);
      },
    };
  });

/**
 * Changes one passage. An agent writes only what is its own or its person's, so a skill of the team
 * or from GitHub stays as it is and gets a changed copy of the same name, which the agent uses from
 * then on. So nothing that was said in one thread reaches people who could not read it there.
 */
export const plannedSkillChange = (
  learner: Learner,
  { name, file, old, new: next, reason: why }: z.output<typeof changeSkillTool.input>,
): Promise<Planned> =>
  orTell(async () => {
    const { records, job, agentId, loads } = learner;
    const { skills, runSkills } = records;
    const reason = reasonText.safeParse(why);
    if (reason.error) {
      return refuse(reason.error);
    }
    const owner = ownerOf(learner);
    const wanted = name.trim().toLowerCase();
    const known = (await runSkills.ofRun(job.runId)).find((skill) => skill.name === wanted);
    // The run keeps the skills it began with, so one that it made or copied since is not among them.
    const own = await skills.ownNamed(agentId, wanted);
    const found = own ?? known;
    if (!found) {
      return `There is no skill named ${name}. Nothing changed.`;
    }
    const isUsed =
      own?.createdBy === agentId ||
      typeof known?.listed === "boolean" ||
      loads?.some((skill) => skill.name === wanted);
    if (!isUsed) {
      return `You have not used the skill ${name} here. Load it first and change it only if it led you wrong. Nothing changed.`;
    }
    const row = await held(learner, found.id);
    if (row.archivedAt) {
      return `The skill ${name} is archived and no longer used. Nothing changed.`;
    }
    if (isForEditors(row)) {
      return `Someone added ${name} for you alone, so only people who can edit you change it, on its page. Nothing changed. Tell them what is wrong with it.`;
    }
    const isOwn = isOwned(row);
    // A personal copy cannot have the same name as the installed skill.
    if (isOwn && (row.newest.source.kind === "github" || row.plugin)) {
      return `${name} is your person's installed skill. Nothing changed. Tell them that Make a copy on its page gives them one that you can improve.`;
    }
    const before = await folderOf(learner, row.id, row.newest);
    const path = file === undefined || file === "SKILL.md" ? null : file;
    const target = path === null ? null : before.files.find((it) => it.path === path);
    const text = target === undefined ? null : target ? textOf(target.bytes) : before.body;
    if (text === null) {
      return `The skill ${name} has no text file named ${path ?? "SKILL.md"}. Load it without file to see its files. Nothing changed.`;
    }
    const edited = applyEdits(text, [{ old, new: next }]);
    if ("refusal" in edited) {
      const now = partOf(text);
      return `${explainRefusal(edited.refusal, "skill")} Nothing changed. The text is now:\n${now.text}`;
    }
    if (path === null) {
      const { error } = saveSkillInput.pick({ body: true }).safeParse({ body: edited.text });
      if (error) {
        return refuse(error);
      }
    }
    const after = {
      ...checkWritten({ ...before, body: path === null ? edited.text : before.body }),
      files: before.files.map((it) =>
        it === target ? { ...it, bytes: Buffer.from(edited.text) } : it,
      ),
    };
    if (changedFiles(before, after).length === 0) {
      return `The skill ${name} says this already. Nothing changed.`;
    }
    const source = isOwn ? row.newest.source : ({ kind: "written" } as const);
    const version = versionOf(after, reason.data, source);
    const learned = (skillId: string, from: number, isNew: boolean) =>
      tell(learner, {
        name: row.newest.name,
        reason: reason.data,
        change: { of: "skill", skillId, file: path, from, to: from + 1, isNew },
      });
    const author = { id: agentId };
    return {
      title: `Change the skill “${row.newest.name}”`,
      content: {
        kind: "changes",
        fields: [
          { name: "Why", value: reason.data },
          await readersOf(learner, "skill"),
          ...(isOwn
            ? []
            : [{ name: "Saved in", value: "A copy of its own. The skill of the team stays." }]),
        ],
        text: path ?? "Instructions",
        edits: [{ old, new: next }],
        skillIds: [row.id],
      },
      run: async () => {
        if (isOwn) {
          await saveVersion(learner, author, row, version);
          await learned(row.id, row.newest.number, false);
          return saved(
            `Saved ${name} as version ${row.newest.number + 1}. It counts from the next message on.`,
          );
        }
        const skillId = randomUUID();
        const from = `Copied from ${row.newest.name}, version ${row.newest.number}`;
        const copy = versionOf(before, from, source);
        if (!(await skills.create(agentId, skillId, owner, copy))) {
          return unchanged(`Someone just changed ${name}. Nothing changed. Try once more.`);
        }
        await saveVersion(learner, author, await held(learner, skillId), version);
        await learned(skillId, 1, true);
        return saved(
          `Saved a changed copy of ${name}. It counts for you from the next message on. The skill of the team stays as it was.`,
        );
      },
    };
  });

type Settings = Awaited<ReturnType<typeof editable>>["newest"];

/**
 * What the names stand for, in the way a run gets its skills: the agent's own one is used instead of
 * a Mine skill of the same name, and that instead of a team skill. What the agent has as its own or
 * made is always on. A switch that would change nothing is an answer for the model.
 */
async function switched(
  { records, agentId }: Learner,
  settings: Settings,
  { on = [], off = [] }: { on?: Array<string> | undefined; off?: Array<string> | undefined } = {},
) {
  const all = (await records.skills.all()).filter((skill) => !skill.archivedAt);
  const added: Array<string> = [];
  const removed: Array<string> = [];
  for (const [names, isOn] of [
    [on, true],
    [off, false],
  ] as const) {
    for (const name of names) {
      const known = all.filter((skill) => skill.newest.name === name.trim().toLowerCase());
      const used = known.find((skill) => skill.agentId) ?? known.find(isOwned) ?? known[0];
      if (!used) {
        return `There is no skill named ${name}. Nothing changed.`;
      }
      const isFixed = known.some(
        (skill) => skill.forAll || [skill.agentId, skill.createdBy].includes(agentId),
      );
      const isChosen = known.some(({ id }) => settings.skillIds.includes(id));
      if (isOn === (isFixed || isChosen)) {
        return `The skill ${name} is ${isOn ? "on" : "off"} already. Nothing changed.`;
      }
      if (isFixed) {
        return `The skill ${name} cannot be switched off here, because it is your own or every agent has it. A person can change that on the page of the skill. Nothing changed.`;
      }
      if (isOn) {
        added.push(used.id);
      } else {
        removed.push(...known.map(({ id }) => id));
      }
    }
  }
  return { added, removed };
}
const listed = (name: string, skills: Array<string> = []) =>
  skills.length > 0 ? [{ name, value: skills.join(", ") }] : [];

/** Needs the same right as the settings on the screen. The run under way keeps its version. */
export async function plannedSettings(
  learner: Learner,
  { name, instructions = [], skills, reason: why }: z.output<typeof changeSettingsTool.input>,
): Promise<Planned> {
  const { records, agentId, job, step } = learner;
  const reason = reasonText.safeParse(why);
  if (reason.error) {
    return refuse(reason.error);
  }
  const askers = askersOf(await records.events.list(job.conversationId), step);
  const asker = askers.at(-1);
  if (!asker) {
    return "Only a person can ask for this. Nothing changed.";
  }
  for (const userId of new Set(askers)) {
    const mayEdit = await records.actingAs(
      userId,
      async () => (await records.agents.find(agentId))?.canEdit,
    );
    if (!mayEdit) {
      const names = await records.actors.names([userId]);
      return `${nameIn(names, userId)} may not change your settings. Nothing changed.`;
    }
  }
  const asEditor = <T>(work: () => Promise<T>) =>
    records.actingAs({ userId: asker, actorId: agentId }, work);
  const row = await asEditor(() => editable(learner, agentId));
  const { newest } = row;
  const edited = applyEdits(newest.instructions, instructions);
  if ("refusal" in edited) {
    return `${explainRefusal(edited.refusal, "instructions")} Nothing changed. Your instructions are now:\n${newest.instructions}`;
  }
  const nameBefore = row.actor.name ?? "";
  // Someone can change it while the model writes or a card waits.
  if (name && name.old !== nameBefore) {
    return `Your name is ${nameBefore} by now. Nothing changed.`;
  }
  const change = await switched(learner, newest, skills);
  if (typeof change === "string") {
    return change;
  }
  const { data: input, error } = agentInput.safeParse({
    name: name?.new ?? nameBefore,
    face: row.actor.face,
    instructions: edited.text,
    model: pickedModel(newest),
    skillIds: [...newest.skillIds, ...change.added].filter((id) => !change.removed.includes(id)),
  });
  if (error) {
    return refuse(error);
  }
  if (input.name === nameBefore && isSameWork(newest, input)) {
    return "Your settings say this already. Nothing changed.";
  }
  return {
    title: "Change its own settings",
    content: {
      kind: "changes",
      fields: [
        { name: "Why", value: reason.data },
        await readersOf(learner, "settings"),
        ...(input.name === nameBefore
          ? []
          : [
              { name: "Name now", value: nameBefore },
              { name: "New name", value: input.name },
            ]),
        ...listed("Skills to switch on", skills?.on),
        ...listed("Skills to switch off", skills?.off),
      ],
      text: "Instructions",
      edits: instructions,
      skillIds: [...change.added, ...change.removed],
    },
    run: async () => {
      const to = await asEditor(async () => {
        await changeAgent(learner, agentId, row, input);
        return (await editable(learner, agentId)).newest.number;
      });
      const saves = { of: "settings", nameBefore, from: newest.number, to } as const;
      const lesson = { name: input.name, reason: reason.data, change: saves };
      await records.events.append(job, { kind: "learned", content: lesson });
      return saved(
        "Saved. It counts from the next message on, and people can undo it in this thread.",
      );
    },
  };
}

import { randomUUID } from "node:crypto";
import { agentInput, createSkillInput, saveSkillInput, textOf } from "@company/shared";
import type { Lesson, RequestContent } from "@company/shared";
import type { z } from "zod";
import { applyEdits, explainRefusal } from "../domain/edits.ts";
import { askersOf } from "../domain/learning.ts";
import type { changeSettingsTool, changeSkillTool, createSkillTool } from "../domain/learning.ts";
import { partOf } from "../domain/part.ts";
import { changedFiles, checkWritten, SkillError } from "../domain/skill-folder.ts";
import type { Reader } from "../repositories/database.ts";
import { pickedModel } from "../repositories/picked-model.ts";
import type { Job } from "../repositories/queue.ts";
import type { Owner } from "../repositories/skill-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { changeAgent, editable, isSameWork } from "./agents.ts";
import { folderOf, held, isOwned, saveVersion, versionOf } from "./skills.ts";

/** An agent in a thread, inside the transaction that also saves what comes of its call. */
interface Learner {
  records: WorkspaceRecords;
  reader: Reader;
  job: Job;
  agentId: string;
  step: number;
}

/** What the model gets back, and whether something changed. */
interface Outcome {
  output: string;
  isDone: boolean;
}
/**
 * What a call would do, as people see it on a card, and how to do exactly that. A string is an
 * answer for the model, when there is nothing to do.
 */
export type Planned =
  | { title: string; content: RequestContent; run: () => Promise<Outcome> }
  | string;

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

/** For whom a lesson counts, on the card. */
async function reachOf({ records: { runs }, job }: Learner) {
  const agent = await runs.agentOf(job.runId);
  return agent?.kind === "private" ? `Only ${agent.person}` : `Everyone who uses ${agent?.name}`;
}

/** The line in the thread. From here on, the steps count anew that lead to a look back. */
async function tell({ records: { runs }, job }: Learner, lesson: Lesson) {
  await runs.append(job, { kind: "learned", content: lesson });
  await runs.markLookedBack(job.conversationId);
}

/** For the model, which has to send what is right. */
const refuse = ({ issues: [issue] }: z.ZodError) =>
  `${issue?.path[0]?.toString() ?? "reason"}: ${issue?.message} Nothing changed.`;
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
    if (await skills.isNameTaken(name, owner.agentId)) {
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
    const version = versionOf(folder, reason.data, null);
    return {
      title: `Save the skill “${name}”`,
      content: {
        kind: "fields",
        fields: [
          { name: "Why", value: reason.data },
          { name: "Counts for", value: await reachOf(learner) },
          { name: "Description", value: description },
          { name: "Instructions", value: body },
          ...files.map((file) => ({ name: file.path, value: file.text })),
        ],
      },
      run: async () => {
        const skillId = randomUUID();
        const owned = { ...owner, source: { kind: "written" } } as const;
        if (!(await skills.create(learner.agentId, skillId, owned, version))) {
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
    const { records, job, agentId } = learner;
    const { skills } = records;
    const reason = reasonText.safeParse(why);
    if (reason.error) {
      return refuse(reason.error);
    }
    const owner = ownerOf(learner);
    const wanted = name.trim().toLowerCase();
    // The run keeps the skills it began with, so one that it copied before is not among them.
    const found =
      (await skills.ownNamed(owner, wanted)) ??
      (await skills.ofRun(job.runId)).find((skill) => skill.name === wanted);
    if (!found) {
      return `There is no skill named ${name}. Nothing changed.`;
    }
    const row = await held(learner, found.id);
    if (row.archivedAt) {
      return `The skill ${name} is archived and no longer used. Nothing changed.`;
    }
    const isOwn = isOwned(row);
    if (isOwn && row.source.kind === "github") {
      return `${name} is your person's own and comes from GitHub, where it stays at one version. Nothing changed. Tell them that Make a copy on its page gives them one that you can improve.`;
    }
    const before = await folderOf(learner, row.id, row.newest);
    const path = file === undefined || file === "SKILL.md" ? null : file;
    const target = path === null ? null : before.files.find((it) => it.path === path);
    const text = target === undefined ? null : target ? textOf(target.bytes) : before.body;
    if (text === null) {
      return `The skill ${name} has no text file named ${file}. Load it without file to see its files. Nothing changed.`;
    }
    const edited = applyEdits(text, [{ old, new: next }]);
    if ("refusal" in edited) {
      const now = partOf(text);
      return `${explainRefusal(edited.refusal, "skill")} Nothing changed. The text is now:\n${now.text}`;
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
    const version = versionOf(after, reason.data, null);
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
          { name: "Counts for", value: await reachOf(learner) },
          ...(isOwn
            ? []
            : [{ name: "Saved in", value: "A copy of its own. The skill of the team stays." }]),
          ...(path === null ? [] : [{ name: "File", value: path }]),
        ],
        edits: [{ old, new: next }],
        skillIds: [row.id],
      },
      run: async () => {
        if (isOwn) {
          await saveVersion(learner, author, row, row.source, version);
          await learned(row.id, row.newest.number, false);
          return saved(
            `Saved ${name} as version ${row.newest.number + 1}. It counts from the next message on.`,
          );
        }
        const skillId = randomUUID();
        const from = `Copied from ${row.newest.name}, version ${row.newest.number}`;
        const owned = { ...owner, source: { kind: "written" } } as const;
        if (!(await skills.create(agentId, skillId, owned, versionOf(before, from, null)))) {
          return unchanged(`Someone just changed ${name}. Nothing changed. Try once more.`);
        }
        await saveVersion(learner, author, await held(learner, skillId), owned.source, version);
        await learned(skillId, 1, true);
        return saved(
          `Saved a changed copy of ${name}. It counts for you from the next message on. The skill of the team stays as it was.`,
        );
      },
    };
  });

/** A team skill and one of the person can have the same name. The person's comes first then. */
const skillsNamed = (
  skills: Awaited<ReturnType<WorkspaceRecords["skills"]["all"]>>,
  names: Array<string> = [],
) =>
  names.map((name) => {
    const known = skills.filter((skill) => skill.newest.name === name.trim().toLowerCase());
    return { name, ids: known.map(({ id }) => id), own: known.find(isOwned)?.id };
  });
const listed = (name: string, skills: ReturnType<typeof skillsNamed>) =>
  skills.length > 0 ? [{ name, value: skills.map((skill) => skill.name).join(", ") }] : [];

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
  const askers = askersOf(await records.runs.events(job.conversationId), step);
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
      const who = (await records.runs.names([userId])).get(userId);
      return `${who} may not change your settings. Nothing changed.`;
    }
  }
  // Only what the agent itself can use, whatever else its editor sees.
  const usable = (await records.skills.all()).filter(
    ({ archivedAt, agentId: owner, forAll }) => !archivedAt && !owner && !forAll,
  );
  const asEditor = <T>(work: () => Promise<T>) =>
    records.actingAs({ userId: asker, actorId: agentId }, work);
  const row = await asEditor(() => editable(learner, agentId));
  const { newest } = row;
  const edited = applyEdits(newest.instructions, instructions);
  if ("refusal" in edited) {
    return `${explainRefusal(edited.refusal, "instructions")} Nothing changed. Your instructions are now:\n${newest.instructions}`;
  }
  const [on, off] = [skillsNamed(usable, skills?.on), skillsNamed(usable, skills?.off)];
  const unknown = [...on, ...off].find(({ ids }) => ids.length === 0);
  if (unknown) {
    return `There is no skill named ${unknown.name} that can be switched on or off. Nothing changed.`;
  }
  const added = on.flatMap(({ ids, own }) => own ?? ids);
  const removed = new Set(off.flatMap(({ ids }) => ids));
  const nameBefore = row.actor.name ?? "";
  const { data: input, error } = agentInput.safeParse({
    name: name ?? nameBefore,
    face: row.actor.face,
    instructions: edited.text,
    model: pickedModel(newest),
    skillIds: [...newest.skillIds, ...added].filter((id) => !removed.has(id)),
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
        ...(input.name === nameBefore ? [] : [{ name: "New name", value: input.name }]),
        ...listed("Skills to switch on", on),
        ...listed("Skills to switch off", off),
      ],
      edits: instructions,
      skillIds: [...added, ...removed],
    },
    run: async () => {
      const to = await asEditor(async () => {
        await changeAgent(learner, agentId, row, input);
        return (await editable(learner, agentId)).newest.number;
      });
      const change = { of: "settings", nameBefore, from: newest.number, to } as const;
      const lesson = { name: input.name, reason: reason.data, change };
      await records.runs.append(job, { kind: "learned", content: lesson });
      return saved(
        "Saved. It counts from the next message on, and people can undo it in this thread.",
      );
    },
  };
}

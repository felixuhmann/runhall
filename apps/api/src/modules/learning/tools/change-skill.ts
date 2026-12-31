import { saveSkillInput, textOf } from "@company/shared";
import { z } from "zod";
import { applyEdits, explainRefusal } from "../../../platform/text-edits.ts";
import { partOf } from "../../../platform/text-part.ts";
import { changedFiles } from "../../skills/folder.rules.ts";
import { checkWritten } from "../../skills/markdown.rules.ts";
import type { Skill } from "../../skills/markdown.rules.ts";
import { held, isForEditors, isOwned } from "../../skills/skills.service.ts";
import type { SkillRow } from "../../skills/skills.service.ts";
import { folderOf, versionOf } from "../../skills/versions.service.ts";
import { prepared, refusal } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { reason, reasonText } from "../learning.schemas.ts";
import { improveSkill, orTell, readersOf } from "../learning.service.ts";
import { refuse } from "../learning.text.ts";

const input = z.object({
  name: z.string(),
  file: z.string().optional(),
  old: z.string().min(1),
  new: z.string(),
  reason,
});
type Input = z.output<typeof input>;

/** The skill that the agent used under this name, held, or why the agent cannot change it. */
async function findChangeable(call: Call, name: string): Promise<SkillRow | string> {
  const { records, job, agentId, loads } = call;
  const wanted = name.trim().toLowerCase();
  const known = (await records.runSkills.ofRun(job.runId)).find((skill) => skill.name === wanted);
  // The run keeps the skills it began with, so one that it made or copied since is not among them.
  const own = await records.skills.ownNamed(agentId, wanted);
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
  const row = await held(call, found.id);
  if (row.archivedAt) {
    return `The skill ${name} is archived and no longer used. Nothing changed.`;
  }
  if (isForEditors(row)) {
    return `Someone added ${name} for you alone, so only people who can edit you change it, on its page. Nothing changed. Tell them what is wrong with it.`;
  }
  // A personal copy cannot have the same name as the installed skill.
  if (isOwned(row) && (row.newest.source.kind === "github" || row.plugin)) {
    return `${name} is your person's installed skill. Nothing changed. Tell them that Make a copy on its page gives them one that you can improve.`;
  }
  return row;
}

/** The skill with one passage replaced. `path` is the file it is in, and null for the instructions. */
function replaced(
  before: Skill,
  path: string | null,
  { name, old, new: next }: Input,
): Skill | string {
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
  return changedFiles(before, after).length === 0
    ? `The skill ${name} says this already. Nothing changed.`
    : after;
}

/**
 * Changes one passage. An agent writes only what is its own or its person's, so a skill of the team
 * or from GitHub stays as it is and gets a changed copy of the same name, which the agent uses from
 * then on. So nothing that was said in one thread reaches people who could not read it there.
 */
const plan = (call: Call, given: Input): Promise<Approvable | string> =>
  orTell(async () => {
    const { name, file, old, new: next } = given;
    const said = reasonText.safeParse(given.reason);
    if (said.error) {
      return refuse(said.error);
    }
    const row = await findChangeable(call, name);
    if (typeof row === "string") {
      return row;
    }
    const { id, newest } = row;
    const before = await folderOf(call, id, newest);
    const path = file === undefined || file === "SKILL.md" ? null : file;
    const after = replaced(before, path, given);
    if (typeof after === "string") {
      return after;
    }
    const isOwn = isOwned(row);
    const version = versionOf(after, said.data, isOwn ? newest.source : { kind: "written" });
    return {
      title: `Change the skill “${newest.name}”`,
      content: {
        kind: "changes",
        fields: [
          { name: "Why", value: said.data },
          await readersOf(call, "skill"),
          ...(isOwn
            ? []
            : [{ name: "Saved in", value: "A copy of its own. The skill of the team stays." }]),
        ],
        text: path ?? "Instructions",
        edits: [{ old, new: next }],
        skillIds: [id],
      },
      run: async () => {
        if (!(await improveSkill(call, { row, before, version, file: path }))) {
          return refusal(`Someone just changed ${name}. Nothing changed. Try once more.`);
        }
        const output = isOwn
          ? `Saved ${name} as version ${newest.number + 1}. It counts from the next message on.`
          : `Saved a changed copy of ${name}. It counts for you from the next message on. The skill of the team stays as it was.`;
        return { output, isDone: true };
      },
    };
  });

export const changeSkill = writes({
  setting: {
    title: "Improve skills",
    about: "Corrects its skills. A team skill gets a changed copy.",
  },
  description:
    "Replaces one passage of a skill you used here. old must appear exactly once. Change the sentence that was wrong instead of adding a note below it. Name file for a passage in one of its files. Never write a password, a key, personal details or anything from your note about a person. reason is one short line people read: what changed and why.",
  input,
  ...prepared(plan),
});

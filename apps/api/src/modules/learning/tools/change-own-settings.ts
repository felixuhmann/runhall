import { agentInput } from "@company/shared";
import { z } from "zod";
import { applyEdits, explainRefusal } from "../../../platform/text-edits.ts";
import { isSameWork } from "../../agents/versions.service.ts";
import { pickedModel } from "../../models/picked-model.rules.ts";
import { nameIn } from "../../runs/requests.text.ts";
import { isOwned } from "../../skills/skills.service.ts";
import type { ListedRow } from "../../skills/skills.service.ts";
import { prepared } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { askersOf } from "../learning.rules.ts";
import { reason, reasonText } from "../learning.schemas.ts";
import { changeOwnSettings as save, ownSettings, readersOf } from "../learning.service.ts";
import { refuse } from "../learning.text.ts";

const input = z.object({
  name: z.object({ old: z.string(), new: z.string() }).optional(),
  instructions: z.array(z.object({ old: z.string(), new: z.string() })).optional(),
  skills: z
    .object({ on: z.array(z.string()).optional(), off: z.array(z.string()).optional() })
    .optional(),
  reason,
});
type Input = z.output<typeof input>;

/** The last person who asked for this, when everyone who did may edit the agent, or why not. */
async function findAsker({ records, agentId, job, step }: Call): Promise<{ id: string } | string> {
  const askers = askersOf(await records.events.list(job.conversationId), step);
  const id = askers.at(-1);
  if (!id) {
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
  return { id };
}

/**
 * The IDs that one switch adds or removes. A name stands for what a run would get: the agent's own
 * skill is used instead of a Mine skill of the same name, and that instead of a team skill. What the
 * agent has as its own or made is always on. A switch that would change nothing is an answer for the
 * model.
 */
function switched(
  skills: Array<ListedRow>,
  { agentId, chosen }: { agentId: string; chosen: Array<string> },
  name: string,
  isOn: boolean,
): Array<string> | string {
  const known = skills.filter((skill) => skill.newest.name === name.trim().toLowerCase());
  const used = known.find((skill) => skill.agentId) ?? known.find(isOwned) ?? known[0];
  if (!used) {
    return `There is no skill named ${name}. Nothing changed.`;
  }
  const isFixed = known.some(
    (skill) => skill.forAll || [skill.agentId, skill.createdBy].includes(agentId),
  );
  const isChosen = known.some(({ id }) => chosen.includes(id));
  if (isOn === (isFixed || isChosen)) {
    return `The skill ${name} is ${isOn ? "on" : "off"} already. Nothing changed.`;
  }
  if (isFixed) {
    return `The skill ${name} cannot be switched off here, because it is your own or every agent has it. A person can change that on the page of the skill. Nothing changed.`;
  }
  return isOn ? [used.id] : known.map(({ id }) => id);
}

async function findSwitches(
  { records, agentId }: Call,
  chosen: Array<string>,
  { on = [], off = [] }: NonNullable<Input["skills"]> = {},
): Promise<{ added: Array<string>; removed: Array<string> } | string> {
  const skills = (await records.skills.all()).filter((skill) => !skill.archivedAt);
  const added: Array<string> = [];
  const removed: Array<string> = [];
  for (const [names, isOn, ids] of [
    [on, true, added],
    [off, false, removed],
  ] as const) {
    for (const name of names) {
      const found = switched(skills, { agentId, chosen }, name, isOn);
      if (typeof found === "string") {
        return found;
      }
      ids.push(...found);
    }
  }
  return { added, removed };
}

const listed = (name: string, skills: Array<string> = []) =>
  skills.length > 0 ? [{ name, value: skills.join(", ") }] : [];

/** Needs the same right as the settings on the screen. The run under way keeps its version. */
async function plan(call: Call, given: Input): Promise<Approvable | string> {
  const { name, instructions = [], skills } = given;
  const said = reasonText.safeParse(given.reason);
  if (said.error) {
    return refuse(said.error);
  }
  const asker = await findAsker(call);
  if (typeof asker === "string") {
    return asker;
  }
  const row = await ownSettings(call, asker.id);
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
  const change = await findSwitches(call, newest.skillIds, skills);
  if (typeof change === "string") {
    return change;
  }
  const { data: settings, error } = agentInput.safeParse({
    name: name?.new ?? nameBefore,
    face: row.actor.face,
    instructions: edited.text,
    model: pickedModel(newest),
    skillIds: [...newest.skillIds, ...change.added].filter((id) => !change.removed.includes(id)),
  });
  if (error) {
    return refuse(error);
  }
  const isRenamed = settings.name !== nameBefore;
  if (!isRenamed && isSameWork(newest, settings)) {
    return "Your settings say this already. Nothing changed.";
  }
  return {
    title: "Change its own settings",
    content: {
      kind: "changes",
      fields: [
        { name: "Why", value: said.data },
        await readersOf(call, "settings"),
        ...(isRenamed
          ? [
              { name: "Name now", value: nameBefore },
              { name: "New name", value: settings.name },
            ]
          : []),
        ...listed("Skills to switch on", skills?.on),
        ...listed("Skills to switch off", skills?.off),
      ],
      text: "Instructions",
      edits: instructions,
      skillIds: [...change.added, ...change.removed],
    },
    run: async () => {
      await save(call, asker.id, row, settings, said.data);
      return {
        output: "Saved. It counts from the next message on, and people can undo it in this thread.",
        isDone: true,
      };
    },
  };
}

export const changeOwnSettings = writes({
  setting: {
    title: "Change its own settings",
    about: "Changes its name, instructions and skills when someone who can edit it asks.",
  },
  savesAgent: true,
  description:
    "Changes your own name, instructions or skills when the person who wrote to you asks you to. It applies from the next message on and can be undone. For another name, give your name as it is now as old. An edit of the instructions replaces old, which must appear exactly once, and an empty old adds a line at the end. skills switches skills on or off by name. Never write a password, a key or anything from your note about a person.",
  input,
  ...prepared(plan),
});

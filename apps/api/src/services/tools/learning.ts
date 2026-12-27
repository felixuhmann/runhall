import { changeSettingsTool, changeSkillTool, createSkillTool } from "../../domain/learning.ts";
import { plannedSettings, plannedSkill, plannedSkillChange } from "../learning.ts";
import type { Planned } from "../learning.ts";
import { writes } from "./tool.ts";
import type { Call, Outcome, RunContext } from "./tool.ts";

const offered = ({ agentId }: RunContext) => agentId !== null;

/** A card and a call without one do the same, because both come from one plan. */
const does = <Input>(plan: (call: Call, input: Input) => Promise<Planned>) => ({
  card: plan,
  run: async (call: Call, input: Input): Promise<Outcome> => {
    const planned = await plan(call, input);
    return typeof planned === "string" ? { output: planned, isDone: false } : planned.run();
  },
});

export const learningTools = {
  create_skill: writes({
    offered,
    setting: { title: "Create skills", about: "Saves work that comes up again as a skill." },
    description:
      "Creates a skill for work that will come up again. Write it for an agent that has not seen this thread: when to use it, what it needs, the steps, and how to tell that it worked. Never write a password, a key, personal details or anything from your note about a person. When a skill covers the task already, improve that one instead of adding a second.",
    input: createSkillTool.input,
    ...does(plannedSkill),
  }),
  change_skill: writes({
    offered,
    setting: {
      title: "Improve skills",
      about: "Corrects its skills. A team skill gets a changed copy.",
    },
    description:
      "Replaces one passage of a skill you used here. old must appear exactly once. Change the sentence that was wrong instead of adding a note below it. Name file for a passage in one of its files. Never write a password, a key, personal details or anything from your note about a person. reason is one short line people read: what changed and why.",
    input: changeSkillTool.input,
    ...does(plannedSkillChange),
  }),
  change_own_settings: writes({
    offered,
    setting: {
      title: "Change its own settings",
      about: "Changes its name, instructions and skills when someone who can edit it asks.",
    },
    savesAgent: true,
    description:
      "Changes your own name, instructions or skills when the person who wrote to you asks you to. It applies from the next message on and can be undone. For another name, give your name as it is now as old. An edit of the instructions replaces old, which must appear exactly once, and an empty old adds a line at the end. skills switches skills on or off by name. Never write a password, a key or anything from your note about a person.",
    input: changeSettingsTool.input,
    ...does(plannedSettings),
  }),
};

import { reads } from "../../tools/tool.ts";
import type { RunContext } from "../../tools/tool.ts";
import { hasSkills } from "../skills.rules.ts";
import { findSkillsTool } from "../skills.schemas.ts";

const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Those with the most words of the query in their name or description first. */
function bestFor({ skills, serverSkills }: RunContext, query: string) {
  const wanted = [...new Set(wordsIn(query))];
  const scored = [...skills, ...serverSkills].map((skill) => {
    const words = wordsIn(`${skill.name} ${skill.description}`);
    return {
      skill,
      hits: wanted.filter((word) => words.some((it) => it.startsWith(word))).length,
    };
  });
  return scored
    .filter(({ hits }) => hits > 0)
    .toSorted((one, other) => other.hits - one.hits)
    .slice(0, 20)
    .map(({ skill: { name, description } }) => ({ name, description }));
}

export const findSkills = reads({
  offered: hasSkills,
  setting: null,
  description:
    "Finds local and connected skills by words in their name and description, also those that are not switched on for you. Use it when a task needs a method you do not have. Load one by its name.",
  input: findSkillsTool.input,
  run: async (context, { query }) => ({ skills: bestFor(context, query) }),
});

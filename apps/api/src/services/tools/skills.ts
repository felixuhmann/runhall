import { textOf } from "@company/shared";
import type { z } from "zod";
import { findSkillsTool, loadSkillTool } from "../../domain/skill-use.ts";
import { partOf } from "../../domain/part.ts";
import type { WorkspaceRecords } from "../../repositories/workspace-records.ts";
import { enterAs } from "../gate.ts";
import { reads } from "./tool.ts";
import type { RunContext } from "./tool.ts";

async function loadSkill(
  { skills }: WorkspaceRecords,
  { job: { runId }, loads }: RunContext,
  { name, file, from }: z.output<typeof loadSkillTool.input>,
): Promise<z.output<typeof loadSkillTool.output> | string> {
  const known = await skills.ofRun(runId);
  const found = known.find((skill) => skill.name === name.trim().toLowerCase());
  if (!found) {
    const names = known.filter(({ listed }) => listed !== null).map((skill) => skill.name);
    return [
      `There is no skill named ${name}.`,
      names.length > 0 ? `Your skills: ${names.join(", ")}.` : "You have no skills switched on.",
      ...(known.length > names.length ? ["Find others with find_skills."] : []),
    ].join(" ");
  }
  const skill = loads
    ? (loads.find(({ id }) => id === found.id) ?? (await skills.usedBy(runId, found.id)))
    : await skills.pin(runId, found.id);
  loads?.push(skill);
  if (file === undefined || file === "SKILL.md") {
    return skills.load(skill, from);
  }
  const bytes = await skills.file(skill.id, skill.version, file);
  if (!bytes) {
    return `The skill ${skill.name} has no file named ${file}. Load it without file to see its files.`;
  }
  const text = textOf(bytes);
  return text === null
    ? `${file} is not a text file, so its contents cannot be shown. It has ${bytes.length.toLocaleString("en")} bytes.`
    : { skill, file, ...partOf(text, from) };
}

const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Those with the most words of the query in their name or description first. */
async function findSkills({ skills }: WorkspaceRecords, runId: string, query: string) {
  const wanted = [...new Set(wordsIn(query))];
  const scored = (await skills.ofRun(runId)).map((skill) => {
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

/** As whoever reads in the thread. */
const inRecords = <T>(
  { runtime, reader, job }: RunContext,
  work: (records: WorkspaceRecords) => Promise<T>,
) => enterAs(runtime.database, job.workspaceId, reader, ({ records }) => work(records));

/** Ask has only what a person started with `/`, so it can read the files of that. */
export const skillTools = {
  load_skill: reads({
    offered: ({ skills }) => skills.length > 0,
    setting: null,
    description:
      "Returns the instructions of one of your skills and the names of its files. Call it before a task the skill covers. To read a file, call it again with file. A long text comes in parts.",
    input: loadSkillTool.input,
    run: (context, input) => inRecords(context, (records) => loadSkill(records, context, input)),
  }),
  find_skills: reads({
    offered: ({ agentId, skills }) => agentId !== null && skills.length > 0,
    setting: null,
    description:
      "Finds skills of this team by words in their name and description, also those that are not switched on for you. Use it when a task needs a method you do not have. Load one by its name.",
    input: findSkillsTool.input,
    run: async (context, { query }) => ({
      skills: await inRecords(context, (records) => findSkills(records, context.job.runId, query)),
    }),
  }),
};

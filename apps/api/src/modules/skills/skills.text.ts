import type { Lookup } from "@company/shared";
import { findSkillsTool, loadSkillTool } from "./skills.schemas.ts";

/** What the tools for skills look like to a person. Null for any other tool. */
export function skillLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  if (toolName === "find_skills") {
    const { data: call } = findSkillsTool.input.safeParse(input);
    const { data: result } = findSkillsTool.output.safeParse(output);
    return call
      ? {
          kind: "skills",
          query: call.query,
          found: output === undefined ? null : (result?.skills.length ?? 0),
        }
      : null;
  }
  if (toolName !== "load_skill") {
    return null;
  }
  const { data: call } = loadSkillTool.input.safeParse(input);
  const { data: result } = loadSkillTool.output.safeParse(output);
  return call
    ? {
        kind: "skill",
        name: call.name,
        file: call.file ?? null,
        skill: result?.skill ?? null,
        isDone: output !== undefined,
      }
    : null;
}

/** What `find_skills` gave the model, as Markdown. Null for another result. */
export function foundSkills(output: unknown): string | null {
  const { data } = findSkillsTool.output.safeParse(output);
  return (
    (data &&
      (data.skills.map(({ name, description }) => `- **${name}** ${description}`).join("\n") ||
        "It found no skills.")) ??
    null
  );
}

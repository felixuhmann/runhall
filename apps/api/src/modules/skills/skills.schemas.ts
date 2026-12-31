import { z } from "zod";

/** The version of a skill that a run has. */
const usedSkill = z.object({ id: z.string(), name: z.string(), version: z.int() });
export type UsedSkill = z.infer<typeof usedSkill>;

/** A skill that a person started with `/`, before the run checks its tools. */
export const startedSkill = usedSkill.extend({ text: z.string(), requires: z.array(z.string()) });
export type StartedSkill = z.infer<typeof startedSkill>;

const from = z.int().min(0).optional();
export const loadSkillTool = {
  input: z.object({ name: z.string(), file: z.string().optional(), from }),
  output: z.object({
    skill: z.union([usedSkill, z.object({ id: z.string(), server: z.string(), name: z.string() })]),
    file: z.string().optional(),
    text: z.string(),
    more: z.string().optional(),
    files: z.array(z.string()).optional(),
    note: z.string().optional(),
  }),
};

export const findSkillsTool = {
  input: z.object({ query: z.string() }),
  output: z.object({ skills: z.array(z.object({ name: z.string(), description: z.string() })) }),
};

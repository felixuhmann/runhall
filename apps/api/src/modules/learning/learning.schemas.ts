import { z } from "zod";

const reason = z
  .string()
  .describe("One short line for people, at most 200 characters: what changed and why.");

export const createSkillTool = {
  input: z.object({
    name: z.string().describe("Small letters and hyphens, such as weekly-report."),
    description: z.string().describe("What it does and when to use it."),
    body: z.string(),
    files: z.array(z.object({ path: z.string(), text: z.string() })).optional(),
    reason,
  }),
};
export const changeSkillTool = {
  input: z.object({
    name: z.string(),
    file: z.string().optional(),
    old: z.string().min(1),
    new: z.string(),
    reason,
  }),
};
export const changeSettingsTool = {
  input: z.object({
    name: z.object({ old: z.string(), new: z.string() }).optional(),
    instructions: z.array(z.object({ old: z.string(), new: z.string() })).optional(),
    skills: z
      .object({ on: z.array(z.string()).optional(), off: z.array(z.string()).optional() })
      .optional(),
    reason,
  }),
};

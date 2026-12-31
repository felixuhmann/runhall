import { saveSkillInput } from "@company/shared";
import { z } from "zod";

/** Of each tool with which an agent learns, as it tells the model. */
export const reason = z
  .string()
  .describe("One short line for people, at most 200 characters: what changed and why.");

/** What people can read of it. Checked apart, so that the model hears what is wrong. */
export const reasonText = saveSkillInput.shape.reason.min(1, "Say what changed and why.");

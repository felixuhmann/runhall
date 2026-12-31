import { z } from "zod";
import { instant } from "../primitives.ts";

const toolRule = z.enum(["on", "ask", "off"]);
export type ToolRule = z.infer<typeof toolRule>;
/** A tool of an agent that people can change. */
export const agentTool = z.object({
  tool: z.string(),
  title: z.string(),
  about: z.string(),
  rule: toolRule,
  /** Reading never asks. */
  choices: z.array(toolRule),
  /** Who chose the rule, or null while nobody has. */
  set: z.object({ by: z.string(), at: instant }).nullable(),
  /** What people allowed on a card and nobody took back, oldest first. Only while it asks. */
  grants: z.array(
    z.object({
      by: z.string(),
      at: instant,
      /** For themselves, for one thread and its tasks, for one routine, or for everyone who uses the agent. */
      scope: z.enum(["person", "thread", "routine", "everyone"]),
    }),
  ),
});
export type AgentTool = z.infer<typeof agentTool>;
/** `base` is the rule the person saw. Choosing Ask also takes back what anyone allowed. */
export const setAgentToolInput = z.object({ rule: toolRule, base: toolRule });

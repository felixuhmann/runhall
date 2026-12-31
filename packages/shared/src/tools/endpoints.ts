import { z } from "zod";
import { agentTool, setAgentToolInput } from "../agents/tool-rule.ts";
import { agentPath, ofAgent } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";

const ofTool = ofAgent.extend({ tool: z.string() });

export const agentTools = {
  listSkillServers: {
    method: "GET",
    path: `${agentPath}/skill-servers`,
    param: ofAgent,
    response: z.array(
      z.object({ name: z.string(), state: z.enum(["ready", "choose", "connect"]) }),
    ),
  },
  /** The tools whose rule people can change. */
  list: { method: "GET", path: `${agentPath}/tools`, param: ofAgent, response: z.array(agentTool) },
  /**
   * For whoever can edit the agent. It adds no version and applies from the next step. Answers
   * `invalid` for a tool or rule that is not a choice, and `changed_elsewhere` when the rule is no
   * longer `base`.
   */
  set: {
    method: "PUT",
    path: `${agentPath}/tools/:tool`,
    param: ofTool,
    json: setAgentToolInput,
    response: z.array(agentTool),
  },
} as const satisfies Contracts;

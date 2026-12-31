import { z } from "zod";
import { agentTool, setAgentToolInput } from "../agents/tool-rule.ts";
import { agentPath, nothing } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";

export const toolsEndpoints = {
  skillServers: {
    method: "GET",
    path: `${agentPath}/skill-servers`,
    input: nothing,
    output: z.array(z.object({ name: z.string(), state: z.enum(["ready", "choose", "connect"]) })),
  },
  /** The tools whose rule people can change. */
  agentTools: {
    method: "GET",
    path: `${agentPath}/tools`,
    input: nothing,
    output: z.array(agentTool),
  },
  /**
   * For whoever can edit the agent. It adds no version and applies from the next step. Answers
   * `invalid` for a tool or rule that is not a choice, and `changed_elsewhere` when the rule is no
   * longer `base`.
   */
  setAgentTool: {
    method: "PUT",
    path: `${agentPath}/tools/:tool`,
    input: setAgentToolInput,
    output: z.array(agentTool),
  },
} as const satisfies Endpoints;

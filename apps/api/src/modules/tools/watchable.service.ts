import { chosenTools } from "@company/shared";
import type { WatchableTool } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { chosenWith } from "../connections/access.service.ts";
import { aliasOf } from "../connections/connected-tools.rules.ts";
import { fieldsOf } from "./fields.rules.ts";
import { isOn } from "./reading.service.ts";
import { defaultRule } from "./tools.rules.ts";

/** Those that `readFor` would call for a new routine and that a form can ask for. */
export function listWatchable(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: { workspaceId: string; agentId: string },
): Promise<Array<WatchableTool>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const [agent] = await records.agents.usable(agentId);
    if (!agent) {
      throw new Problem("not_found");
    }
    const reader = agent.kind === "public" ? { agentId, privateTo: null } : { userId: actor.id };
    const { bindings } = await chosenWith(records, agent, chosenTools.parse(agent.tools));
    const found: Array<WatchableTool> = [];
    for (const binding of bindings) {
      if (binding.reason === null && binding.item.readOnly) {
        const { choice, server, item } = binding;
        const fields = fieldsOf(item.inputSchema);
        const tool = aliasOf(choice.serverId, choice.name);
        const place = { agentId, reader, routineId: null, tool };
        if (fields && (await isOn(records, tools, place, defaultRule(item.readOnly)))) {
          found.push({ tool, name: `${server} · ${item.name}`, fields });
        }
      }
    }
    return found;
  });
}

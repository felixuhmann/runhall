import { chosenTools } from "@company/shared";
import type { AgentTool, ToolOwner, ToolRule } from "@company/shared";
import { aliasOf, defaultRule } from "../domain/connected.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { chosenWith } from "./connections.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { changeableTools } from "./tools/registry.ts";

interface Target {
  workspaceId: string;
  agentId: string;
}

const scopeOf = ({
  userId,
  conversationId,
}: {
  userId: string | null;
  conversationId: string | null;
}) => (userId !== null ? "person" : conversationId !== null ? "thread" : "everyone");

async function describe(
  { toolRules }: WorkspaceRecords,
  agentId: string,
  choices: ReturnType<typeof changeableTools>,
): Promise<Array<AgentTool>> {
  const { rules, grants } = await toolRules.history(agentId);
  return choices.map(({ key, isRead, title, about, rule }) => {
    const saved = rules.find(({ tool }) => tool === key);
    return {
      tool: key,
      title,
      about,
      rule: saved?.rule ?? rule,
      choices: isRead ? ["on", "off"] : ["on", "ask", "off"],
      set: saved ? { by: saved.by, at: saved.setAt.toISOString() } : null,
      grants: grants
        .filter(({ tool }) => tool === key)
        .map((grant) => ({
          by: grant.by,
          at: grant.grantedAt.toISOString(),
          scope: scopeOf(grant),
        })),
    };
  });
}

/** Only for whoever can edit the agent. Its tools stay as they are until the transaction ends. */
async function settings(records: WorkspaceRecords, agentId: string) {
  await records.agents.lockShared([agentId]);
  const agent = await records.agents.find(agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  if (!agent.canEdit) {
    throw new Problem("forbidden");
  }
  const choices = changeableTools();
  const chosen = chosenTools.parse(agent.newest.tools);
  if (!chosen.length) {
    return choices;
  }
  const owner: ToolOwner = agent.kind === "public" ? { kind: "agent", agentId } : { kind: "me" };
  for (const { choice, server, item, reason } of await chosenWith(records, owner, chosen)) {
    choices.push({
      key: aliasOf(choice.serverId, choice.name),
      title: (server ?? "Removed server") + " · " + choice.name,
      about: reason === null ? item.description : reason,
      rule: defaultRule(item?.readOnly ?? false),
      isRead: false,
    });
  }
  return choices;
}

export function listTools(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<Array<AgentTool>> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const choices = await settings(records, agentId);
    return describe(records, agentId, choices);
  });
}

/** Holds from the next step, also in runs under way. It is no part of a version. */
export function setTool(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId, tool }: Target & { tool: string },
  { rule, base }: { rule: ToolRule; base: ToolRule },
): Promise<Array<AgentTool>> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const choices = await settings(records, agentId);
    await records.toolRules.lock(agentId);
    const now = (await describe(records, agentId, choices)).find((it) => it.tool === tool);
    if (!now?.choices.includes(rule)) {
      throw new Problem("invalid");
    }
    if (now.rule !== rule && now.rule !== base) {
      throw new Problem("changed_elsewhere");
    }
    if (now.rule !== rule || now.grants.length > 0) {
      await records.toolRules.set(actor.id, agentId, tool, rule);
    }
    return describe(records, agentId, choices);
  });
}

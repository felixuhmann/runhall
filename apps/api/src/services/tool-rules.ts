import type { AgentTool, ToolRule } from "@company/shared";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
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
): Promise<Array<AgentTool>> {
  const { rules, grants } = await toolRules.history(agentId);
  return changeableTools().map(({ key, isRead, title, about, rule }) => {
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

async function checkEditor({ agents }: WorkspaceRecords, agentId: string) {
  const agent = await agents.find(agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  if (!agent.canEdit) {
    throw new Problem("forbidden");
  }
}

export function listTools(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<Array<AgentTool>> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    await checkEditor(records, agentId);
    return describe(records, agentId);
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
    await checkEditor(records, agentId);
    await records.toolRules.lock(agentId);
    const now = (await describe(records, agentId)).find((it) => it.tool === tool);
    if (!now?.choices.includes(rule)) {
      throw new Problem("invalid");
    }
    if (now.rule !== rule && now.rule !== base) {
      throw new Problem("changed_elsewhere");
    }
    if (now.rule !== rule || now.grants.length > 0) {
      await records.toolRules.set(actor.id, agentId, tool, rule);
    }
    return describe(records, agentId);
  });
}

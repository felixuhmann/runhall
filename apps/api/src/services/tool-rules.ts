import { chosenTools } from "@company/shared";
import type { AgentTool, ToolOwner, ToolRule } from "@company/shared";
import { aliasOf, defaultRule } from "../domain/connected.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { chosenWith, serverAccess } from "./connections.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { changeableTools, settingOf } from "./tools/registry.ts";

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
async function settings({ computers }: Runtime, records: WorkspaceRecords, agentId: string) {
  await records.agents.lockShared([agentId]);
  const agent = await records.agents.find(agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  if (!agent.canEdit) {
    throw new Problem("forbidden");
  }
  const choices = changeableTools(computers !== null);
  const chosen = chosenTools.parse(agent.newest.tools);
  if (!chosen.length) {
    return choices;
  }
  const owner: ToolOwner = agent.kind === "public" ? { kind: "agent", agentId } : { kind: "me" };
  const { bindings } = await chosenWith(records, owner, chosen);
  for (const { choice, server, item, reason } of bindings) {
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

/** People who use an agent can check requirements without seeing the account or its tools. */
export function skillServers(
  runtime: Runtime,
  userId: string,
  { workspaceId, agentId }: { workspaceId: string; agentId: string },
) {
  return enter(runtime.database, { workspaceId, userId, lock: "shared" }, async ({ records }) => {
    const agent = await records.agents.find(agentId);
    if (!agent?.canUse) {
      throw new Problem("not_found");
    }
    const owner: ToolOwner = agent.kind === "public" ? { kind: "agent", agentId } : { kind: "me" };
    const { accounts, bindings } = await chosenWith(
      records,
      owner,
      chosenTools.parse(agent.newest.tools),
      true,
    );
    const { rules } = await records.toolRules.of(agentId);
    const active = bindings.flatMap(({ choice, server, reason }) =>
      reason === null && settingOf(rules, aliasOf(choice.serverId, choice.name))?.rule !== "off"
        ? [server]
        : [],
    );
    return [...serverAccess(accounts, active)].map(([name, state]) => ({ name, state }));
  });
}

export function listTools(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<Array<AgentTool>> {
  return enter(
    runtime.database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async ({ records }) => describe(records, agentId, await settings(runtime, records, agentId)),
  );
}

/** Holds from the next step, also in runs under way. It is no part of a version. */
export function setTool(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, agentId, tool }: Target & { tool: string },
  { rule, base }: { rule: ToolRule; base: ToolRule },
): Promise<Array<AgentTool>> {
  return enter(
    runtime.database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async ({ records }) => {
      const choices = await settings(runtime, records, agentId);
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
    },
  );
}

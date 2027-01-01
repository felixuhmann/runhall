import { can } from "@company/shared";
import type { ToolOwner } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plug } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { agentsQuery } from "@/features/agents/api/queries";
import { agentSettingsPath } from "@/features/agents/model/address";
import { serversQuery, skillServersQuery } from "@/features/connections/api/queries";
import { ToolSignIn } from "@/features/connections/parts/tool-sign-in";
import type { Setup } from "@/features/connections/parts/tool-sign-in";
import { needOf, needsAccounts } from "@/features/skills/model/needs";
import type { Need } from "@/features/skills/model/needs";
import { useShell } from "@/hooks/use-shell";

/** The MCP servers that a skill needs and does not have yet, with what to do about each. */
export function SkillNeeds({
  names,
  agentId = null,
}: {
  names: Array<string>;
  /** The agent that works with it, or null for the threads of this person. */
  agentId?: string | null;
}) {
  if (!names.length) {
    return null;
  }
  return <Needs names={[...new Set(names)]} agentId={agentId} />;
}

/** Null until everything is known. */
function useNeeds(names: Array<string>, agentId: string | null) {
  const { workspace } = useShell();
  const agents = useQuery({ ...agentsQuery(workspace.id), enabled: !!agentId });
  const agent = agents.data?.find((it) => it.id === agentId) ?? null;
  const access = useQuery({
    ...skillServersQuery(workspace.id, agentId ?? ""),
    enabled: !!agentId,
  });
  const states = access.data ?? [];
  const publicId = agent?.access.kind === "public" ? agent.id : undefined;
  const isAsking = !(agentId && !agent) && needsAccounts(names, { agent, states });
  const servers = useQuery({
    ...serversQuery(workspace.id, publicId),
    enabled: isAsking,
  });
  const error = (agentId && (agents.error || access.error)) || (isAsking && servers.error);
  useEffect(() => {
    if (error) {
      toast.error("Could not check the accounts this skill needs.", { id: "skill-accounts" });
    }
  }, [error]);
  if ((agentId && (!agent || !access.data)) || (isAsking && !servers.data)) {
    return null;
  }
  const canManage = can(workspace.role, "servers.manage");
  const known = { agent, states, servers: (isAsking && servers.data) || [], canManage };
  return {
    agent,
    canManage,
    needs: names.flatMap((name) => {
      const need = needOf(name, known);
      return need ? [{ name, need }] : [];
    }),
  };
}

function Needs({ names, agentId }: { names: Array<string>; agentId: string | null }) {
  const [setup, setSetup] = useState<Setup>();
  const found = useNeeds(names, agentId);
  if (!found) {
    return null;
  }
  const { agent, canManage, needs } = found;
  const publicAgent = agent?.access.kind === "public" ? agent : null;
  const owner: ToolOwner = publicAgent
    ? { kind: "agent", agentId: publicAgent.id }
    : { kind: "me" };
  return (
    <>
      {needs.map(({ name, need }) => (
        <div key={name} className="flex flex-wrap items-center gap-2 text-sm wrap-anywhere">
          <span>Needs {name}</span>
          <NextStep
            need={need}
            agentId={agentId}
            isPublic={publicAgent !== null}
            onConnect={({ server, account }) => {
              const title = publicAgent
                ? "Connect for " + publicAgent.name
                : "Connect your account";
              setSetup({ kind: "account", server, owner, account, title });
            }}
            onAdd={() => {
              setSetup({ kind: "server", name, agentId: canManage ? null : agent?.id });
            }}
          />
        </div>
      ))}
      {setup ? <ToolSignIn setup={setup} close={() => setSetup(undefined)} /> : null}
    </>
  );
}

function NextStep({
  need,
  agentId,
  isPublic,
  onConnect,
  onAdd,
}: {
  need: Need;
  agentId: string | null;
  /** The accounts of a public agent are in its settings. */
  isPublic: boolean;
  onConnect: (need: Extract<Need, { kind: "connect" }>) => void;
  onAdd: () => void;
}) {
  const { workspace } = useShell();
  const toolsPath = agentSettingsPath(workspace.id, agentId ?? "") + "/tools";
  switch (need.kind) {
    case "ask":
      return <span>{need.text}</span>;
    case "chooseTools":
      return (
        <Link className="underline" to={toolsPath}>
          Choose its tools
        </Link>
      );
    case "chooseServer":
      return (
        <Link
          className="underline"
          to={isPublic ? toolsPath : `/w/${workspace.id}/connections/mcp-servers`}
        >
          Choose a server
        </Link>
      );
    case "connect":
      return (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onConnect(need);
          }}
        >
          <Plug data-icon="inline-start" />
          Connect
        </Button>
      );
    case "add":
      return (
        <Button type="button" variant="outline" size="sm" onClick={onAdd}>
          <Plug data-icon="inline-start" />
          Add server
        </Button>
      );
  }
}

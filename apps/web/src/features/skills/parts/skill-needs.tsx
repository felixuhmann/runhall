import { can } from "@company/shared";
import type { ToolOwner } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plug } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { agentsQuery } from "@/features/agents/api/queries";
import { serversQuery, skillServersQuery } from "@/features/connections/api/queries";
import { ToolSignIn } from "@/features/connections/parts/tool-sign-in";
import type { Setup } from "@/features/connections/parts/tool-sign-in";
import { useShell } from "@/hooks/use-shell";

export function SkillNeeds({
  names,
  agentId = null,
}: {
  names: Array<string>;
  agentId?: string | null;
}) {
  if (!names.length) {
    return null;
  }
  return <Needs names={[...new Set(names)]} agentId={agentId} />;
}

function Needs({ names, agentId }: { names: Array<string>; agentId: string | null }) {
  const { workspace } = useShell();
  const workspaceId = workspace.id;
  const [setup, setSetup] = useState<Setup>();
  const agents = useQuery({ ...agentsQuery(workspaceId), enabled: !!agentId });
  const agent = agents.data?.find((it) => it.id === agentId);
  const publicId = agent?.access.kind === "public" ? agent.id : null;
  const readOnly = !!publicId && !agent?.canEdit;
  const access = useQuery({
    ...skillServersQuery(workspaceId, agentId ?? ""),
    enabled: !!agentId,
  });
  const needAccounts =
    !agentId ||
    (!readOnly &&
      !!agent &&
      access.data?.some(({ name, state }) => state === "connect" && names.includes(name)));
  const servers = useQuery({
    ...serversQuery(workspaceId, publicId ?? undefined),
    enabled: !!needAccounts,
  });
  const error = (agentId && (agents.error || access.error)) || (needAccounts && servers.error);
  useEffect(() => {
    if (error) {
      toast.error("Could not check the accounts this skill needs.", { id: "skill-accounts" });
    }
  }, [error]);
  if ((agentId && (!agent || !access.data)) || (needAccounts && !servers.data)) {
    return null;
  }
  const manage = can(workspace.role, "servers.manage");
  const owner: ToolOwner = publicId ? { kind: "agent", agentId: publicId } : { kind: "me" };
  return (
    <>
      {names.map((name) => {
        const matches = needAccounts
          ? (servers.data?.filter(
              (item) => item.name === name && (!item.agent || item.agent.id === agentId),
            ) ?? [])
          : [];
        const accounts = matches.flatMap((item) =>
          item.accounts.filter((account) => publicId || account.owner.kind === "me"),
        );
        const state = access.data?.find((item) => item.name === name)?.state;
        if (agentId ? state === "ready" : accounts.some((it) => it.status === "ready")) {
          return null;
        }
        const server = matches[0];
        const account = accounts.find((it) => it.owner.kind === owner.kind);
        return (
          <div key={name} className="flex flex-wrap items-center gap-2 text-sm wrap-anywhere">
            <span>Needs {name}</span>
            {state === "choose" && agent ? (
              agent.canEdit ? (
                <Link
                  className="underline"
                  to={`/w/${workspaceId}/agents/${agent.id}/settings/tools`}
                >
                  Choose its tools
                </Link>
              ) : (
                <span>Ask someone who can edit {agent.name} to choose its tools.</span>
              )
            ) : readOnly && state === "connect" ? (
              <span>Ask someone who can edit {agent?.name} to connect it.</span>
            ) : server && matches.length === 1 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setSetup({
                    kind: "account",
                    server,
                    owner,
                    account,
                    title: publicId && agent ? "Connect for " + agent.name : "Connect your account",
                  })
                }
              >
                <Plug data-icon="inline-start" />
                Connect
              </Button>
            ) : !server && !manage && !agent?.canEdit ? (
              <span>
                {agent
                  ? `Ask someone who can edit ${agent.name} to add this server.`
                  : "Ask an admin to add this server."}
              </span>
            ) : !server ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setSetup({ kind: "server", name, agentId: manage ? null : agent?.id })
                }
              >
                <Plug data-icon="inline-start" />
                Add server
              </Button>
            ) : (
              <Link
                className="underline"
                to={
                  publicId
                    ? `/w/${workspaceId}/agents/${publicId}/settings/tools`
                    : `/w/${workspaceId}/connections/mcp-servers`
                }
              >
                Choose a server
              </Link>
            )}
          </div>
        );
      })}
      {setup ? <ToolSignIn setup={setup} close={() => setSetup(undefined)} /> : null}
    </>
  );
}

import { can } from "@company/shared";
import type { ToolOwner } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plug } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { ToolSignIn } from "@/components/tool-sign-in";
import type { Setup } from "@/components/tool-sign-in";
import { Button } from "@/components/ui/button";
import { agentsQuery, serversQuery, connectedNamesQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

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
  const servers = useQuery({
    ...serversQuery(workspaceId, publicId ?? undefined),
    enabled: !readOnly && (!agentId || !!agent),
  });
  const ready = useQuery({
    ...connectedNamesQuery(workspaceId, publicId ?? ""),
    enabled: readOnly,
  });
  if (agentId && !agent) {
    return null;
  }
  if (readOnly ? ready.error : servers.error) {
    return <p>Could not check the accounts this skill needs.</p>;
  }
  if (readOnly ? !ready.data : !servers.data) {
    return null;
  }
  const owner: ToolOwner = publicId ? { kind: "agent", agentId: publicId } : { kind: "me" };
  return (
    <>
      {names.map((name) => {
        const matches = servers.data?.filter((item) => item.name === name) ?? [];
        const accounts = matches.flatMap((item) =>
          item.accounts.filter((account) => publicId || account.owner.kind === "me"),
        );
        if (readOnly ? ready.data?.includes(name) : accounts.some((it) => it.status === "ready")) {
          return null;
        }
        const server = matches[0];
        const account = accounts.find((it) => it.owner.kind === owner.kind);
        return (
          <div key={name} className="flex flex-wrap items-center gap-2 text-sm wrap-anywhere">
            <span>Needs {name}</span>
            {readOnly ? (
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
                    title: publicId ? "Connect for " + agent?.name : "Connect your account",
                  })
                }
              >
                <Plug data-icon="inline-start" />
                Connect
              </Button>
            ) : !server && !can(workspace.role, "servers.manage") ? (
              <span>Ask an admin to add this server.</span>
            ) : !server ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSetup({ kind: "server", name })}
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
                    : `/w/${workspaceId}/connections/servers`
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

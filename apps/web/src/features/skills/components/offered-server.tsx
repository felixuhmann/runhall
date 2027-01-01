import { useQuery } from "@tanstack/react-query";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { agentsQuery } from "@/features/agents/api/queries";
import { canAddServers, describeState } from "@/features/skills/model/install";
import type { ServerChoice } from "@/features/skills/model/install";
import type { AudienceChoice } from "@/features/skills/model/skill";
import { useShell } from "@/hooks/use-shell";

/** An MCP server that comes with a plugin. */
export function OfferedServer({
  server: { name, address, state, previous },
  audience,
  isOn,
  onToggle,
}: {
  server: ServerChoice;
  audience: AudienceChoice;
  isOn: boolean;
  onToggle: (isOn: boolean) => void;
}) {
  const { workspace } = useShell();
  return (
    <Card role="group" aria-label={"MCP server " + name}>
      <CardHeader>
        <CardTitle className="wrap-anywhere">MCP server · {name}</CardTitle>
        <CardDescription className="wrap-anywhere">{address}</CardDescription>
        <CardDescription>{describeState(state)}</CardDescription>
        {previous && previous.address !== address ? (
          <CardDescription className="wrap-anywhere">
            Replaces {previous.address}. Everyone must sign in again.
          </CardDescription>
        ) : null}
        {state !== "same" && canAddServers(audience, workspace.role) ? (
          <CardAction>
            <Switch
              aria-label={(previous ? "Update server " : "Add server ") + name}
              checked={isOn}
              onCheckedChange={onToggle}
            />
          </CardAction>
        ) : null}
        {state !== "same" && !canAddServers(audience, workspace.role) ? (
          <CardDescription>
            {audience.kind === "agent" ? "Choose the agent first." : <AskAdmin />}
          </CardDescription>
        ) : null}
      </CardHeader>
    </Card>
  );
}

function AskAdmin() {
  const { workspace } = useShell();
  const editsAgent = useQuery(agentsQuery(workspace.id)).data?.some(({ canEdit }) => canEdit);
  return (
    <>
      Ask an admin to add this server for everyone.
      {editsAgent ? " You can add it for an agent that you can edit." : null}
    </>
  );
}

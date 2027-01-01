import { can } from "@company/shared";
import type { AgentSummary, McpServer } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus, Server } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { agentsQuery } from "@/features/agents/api/queries";
import { OnlyFor } from "@/features/agents/parts/only-for";
import { serversQuery } from "@/features/connections/api/queries";
import { RemoveServer, Account } from "@/features/connections/parts/server-account";
import { ToolSignIn } from "@/features/connections/parts/tool-sign-in";
import type { Setup } from "@/features/connections/parts/tool-sign-in";
import { pluginsPath } from "@/features/skills/model/address";
import { useShell } from "@/hooks/use-shell";

export function McpServers() {
  const { workspace } = useShell();
  const query = useQuery(serversQuery(workspace.id));
  const agents = useQuery(agentsQuery(workspace.id));
  const [setup, setSetup] = useState<Setup>();
  const manage = can(workspace.role, "servers.manage");
  const canAdd = manage || agents.data?.some(({ canEdit }) => canEdit);
  return (
    <Screen
      title="MCP servers"
      actions={
        canAdd ? (
          <Button
            size="sm"
            onClick={() => setSetup({ kind: "server", agentId: manage ? null : undefined })}
          >
            <Plus data-icon="inline-start" />
            Add MCP server
          </Button>
        ) : null
      }
    >
      <p className="text-sm text-muted-foreground">
        An MCP server gives agents the tools of another product, such as a mailbox or a calendar.
      </p>
      <Loaded query={query}>
        {(servers) =>
          servers.length ? (
            <Loaded query={agents}>
              {(known) => (
                <>
                  <p className="text-sm text-muted-foreground">
                    Private agents use your account. Choose tools and connect a public agent’s
                    account in its settings.
                  </p>
                  {servers.map((server) => (
                    <ServerCard
                      key={server.id}
                      server={server}
                      agent={known.find(({ id }) => id === server.agent?.id)}
                      onConnect={setSetup}
                    />
                  ))}
                </>
              )}
            </Loaded>
          ) : (
            <EmptyState
              icon={Server}
              title="No MCP servers yet"
              body={
                canAdd
                  ? "Add one to connect accounts and choose tools for agents."
                  : "An admin can add one for every agent. Then you can connect your account."
              }
            />
          )
        }
      </Loaded>
      {setup ? <ToolSignIn setup={setup} close={() => setSetup(undefined)} /> : null}
    </Screen>
  );
}

function ServerCard({
  server,
  agent,
  onConnect,
}: {
  server: McpServer;
  /** The only one that works with it. */
  agent: AgentSummary | undefined;
  onConnect: (setup: Setup) => void;
}) {
  const { workspace } = useShell();
  const manage = server.agent ? agent?.canEdit : can(workspace.role, "servers.manage");
  const isPublic = agent?.access.kind === "public";
  return (
    <Card role="group" aria-label={server.name}>
      <CardHeader>
        <CardTitle className="wrap-anywhere">{server.name}</CardTitle>
        <CardDescription className="wrap-anywhere">{server.address}</CardDescription>
        {server.plugin ? (
          <CardDescription className="wrap-anywhere">
            <Link className="underline underline-offset-3" to={pluginsPath(workspace.id)}>
              Plugin · {server.plugin.name}
            </Link>
          </CardDescription>
        ) : null}
        {server.agent ? (
          <CardDescription className="wrap-anywhere">
            <OnlyFor agent={server.agent} canEdit={manage === true} tab="/tools" />
          </CardDescription>
        ) : null}
        {manage ? (
          <CardAction>
            <RemoveServer server={server} />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        <div className="grid gap-6">
          {isPublic && manage ? (
            <Account
              server={server}
              owner={{ kind: "agent", agentId: agent.id }}
              title={"Account of " + agent.name}
              onConnect={onConnect}
            />
          ) : null}
          {isPublic && !manage ? (
            <p className="text-sm wrap-anywhere text-muted-foreground">
              {agent.name} uses an account of its own. Whoever can edit it connects that account.
            </p>
          ) : null}
          {isPublic ? null : (
            <Account
              server={server}
              owner={{ kind: "me" }}
              title="Your account"
              onConnect={onConnect}
            />
          )}
          {manage && !server.agent ? (
            <Account
              server={server}
              owner={{ kind: "workspace" }}
              title="Workspace default"
              onConnect={onConnect}
            />
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

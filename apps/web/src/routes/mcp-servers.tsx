import { can, endpoints } from "@company/shared";
import type { AgentSummary, McpServer, ToolAccount, ToolOwner } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plug, Plus, RefreshCw, Server, Trash2, Unplug, Users } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { EmptyState, ErrorText, Loaded } from "@/components/feedback";
import { AgentFace } from "@/components/names";
import { Screen } from "@/components/screen";
import { ToolSignIn } from "@/components/tool-sign-in";
import type { Setup } from "@/components/tool-sign-in";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { agentSettingsPath } from "@/lib/agents";
import { call } from "@/lib/api";
import { explain, formatInstant } from "@/lib/messages";
import { agentsQuery, serversQuery, useChange } from "@/lib/queries";
import { pluginsPath } from "@/lib/skills";
import { useShell } from "@/routes/shell";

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
      workspace={workspace.name}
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
            <span className="flex items-center gap-1.5">
              <AgentFace face={server.agent.face} />
              {manage ? (
                <Link
                  className="min-w-0 underline underline-offset-3"
                  to={agentSettingsPath(workspace.id, server.agent.id) + "/tools"}
                >
                  Only for {server.agent.name}
                </Link>
              ) : (
                <span className="min-w-0">Only for {server.agent.name}</span>
              )}
            </span>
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
          {isPublic ? (
            manage ? (
              <Account
                server={server}
                owner={{ kind: "agent", agentId: agent.id }}
                title={"Account of " + agent.name}
                onConnect={onConnect}
              />
            ) : (
              <p className="text-sm text-muted-foreground wrap-anywhere">
                {agent.name} uses an account of its own. Whoever can edit it connects that account.
              </p>
            )
          ) : (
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

export function RemoveServer({ server }: { server: McpServer }) {
  const { workspace } = useShell();
  const [open, setOpen] = useState(false);
  const remove = useChange(workspace.id, () =>
    call(endpoints.removeServer, { workspaceId: workspace.id, serverId: server.id }, null),
  );
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={"Remove " + server.name}
        onClick={() => setOpen(true)}
      >
        <Trash2 />
      </Button>
      <Confirm
        title={"Remove " + server.name + "?"}
        body={
          (server.agent ? server.agent.name + " loses" : "Everyone loses") +
          " access to this server and all its saved accounts."
        }
        icon={Trash2}
        action="Remove server"
        isOpen={open}
        onOpenChange={setOpen}
        mutation={remove}
        onDone={() => toast.success("Server removed.")}
      />
    </>
  );
}

export function Account({
  server,
  owner,
  title,
  onConnect,
}: {
  server: McpServer;
  owner: ToolOwner;
  title: string;
  onConnect: (setup: Setup) => void;
}) {
  const { workspace } = useShell();
  const heading = useId();
  const account = server.accounts.find((item) => item.owner.kind === owner.kind);
  const inherited = server.fallback;
  const target = { workspaceId: workspace.id, serverId: server.id };
  const options = { revision: account?.revision ?? "", owner };
  const refresh = useChange(workspace.id, () =>
    call(endpoints.changeAccount, target, { ...options, action: { kind: "refresh" } }),
  );
  const [confirmation, setConfirmation] = useState<{
    account: ToolAccount;
    inherit: boolean;
    fallback: McpServer["fallback"];
  }>();
  const change = useChange(workspace.id, async () => {
    if (!confirmation) {
      return;
    }
    await call(endpoints.changeAccount, target, {
      ...options,
      revision: confirmation.account.revision,
      action: confirmation.inherit
        ? { kind: "inherit", workspaceRevision: confirmation.fallback?.revision ?? null }
        : { kind: "revoke" },
    });
  });
  const ready = account?.status === "ready";
  const inherit = confirmation?.inherit;
  return (
    <div className="grid min-w-0 gap-2">
      <h3 id={heading} className="font-medium wrap-anywhere">
        {title}
      </h3>
      {account ? (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {account.label} ·{" "}
          {ready
            ? account.tools.length + " tools · Checked " + formatInstant(account.checkedAt)
            : "Reconnect needed"}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={refresh.isPending}
          aria-describedby={heading}
          onClick={() => onConnect({ kind: "account", title, owner, server, account })}
        >
          <Plug data-icon="inline-start" />
          {account ? "Reconnect" : "Connect"}
        </Button>
        {ready ? (
          <>
            <PendingButton
              variant="outline"
              size="sm"
              pending={refresh.isPending}
              icon={RefreshCw}
              onClick={() =>
                refresh.mutate(undefined, { onSuccess: () => toast.success("Tools refreshed.") })
              }
            >
              Refresh tools
            </PendingButton>
            <Button
              variant="ghost"
              size="sm"
              disabled={refresh.isPending}
              onClick={() => setConfirmation({ account, inherit: false, fallback: inherited })}
            >
              <Unplug data-icon="inline-start" />
              Revoke
            </Button>
          </>
        ) : null}
        {owner.kind === "agent" && account && !server.agent ? (
          <Button
            size="sm"
            variant="outline"
            disabled={refresh.isPending}
            onClick={() => setConfirmation({ account, inherit: true, fallback: inherited })}
          >
            <Users data-icon="inline-start" />
            Use workspace default
          </Button>
        ) : null}
      </div>
      {refresh.error ? <ErrorText>{explain(refresh.error)}</ErrorText> : null}
      {confirmation ? (
        <Confirm
          title={inherit ? "Use workspace default?" : "Revoke access?"}
          body={
            inherit
              ? "Remove " +
                confirmation.account.label +
                ". " +
                (confirmation.fallback
                  ? confirmation.fallback.status === "ready"
                    ? "The agent will use " + confirmation.fallback.label + "."
                    : "The workspace account needs to be reconnected."
                  : "No workspace account is connected yet.")
              : "Runhall will forget the credentials for " +
                confirmation.account.label +
                ". Sign in again to restore access."
          }
          icon={inherit ? Users : Unplug}
          isOpen
          onOpenChange={(open) => {
            if (!open && !change.isPending) {
              setConfirmation(undefined);
            }
          }}
          action={inherit ? "Use workspace default" : "Revoke"}
          mutation={change}
          onDone={() => setConfirmation(undefined)}
        />
      ) : null}
    </div>
  );
}

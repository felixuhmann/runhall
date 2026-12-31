import { endpoints } from "@company/shared";
import type { Agent, ChosenTools, McpServer, ToolAccount } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Package, Plug, Plus, Save, Server, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { EmptyState, ErrorText, Loaded } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";
import { agentQuery } from "@/features/agents/api/queries";
import { serversQuery } from "@/features/connections/api/queries";
import { Account, RemoveServer } from "@/features/connections/parts/server-account";
import { ToolSignIn } from "@/features/connections/parts/tool-sign-in";
import type { Setup } from "@/features/connections/parts/tool-sign-in";
import { audienceSearch, pluginsPath } from "@/features/skills/model/skills";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { formDraft } from "@/lib/leaving";

export function AgentTools({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const workspaceId = workspace.id;
  const client = useQueryClient();
  const query = useQuery(serversQuery(workspaceId, agent.id));
  const [setup, setSetup] = useState<Setup>();
  const [filter, setFilter] = useState("");
  const [edit, setEdit] = useState<{ base: number; tools: ChosenTools }>();
  const tools = edit?.tools ?? agent.newest.tools;
  const [draft] = useState(formDraft);
  useEffect(() => draft.set(!!edit), [draft, edit]);
  const save = useChange(workspaceId, async (input: NonNullable<typeof edit>) => {
    await sendAndShow(client, agentQuery(workspaceId, agent.id), () =>
      call(endpoints.setAgentTools, { workspaceId, agentId: agent.id }, input),
    );
    setEdit(undefined);
  });
  const isPublic = agent.access.kind === "public";
  const change = (next: ChosenTools) =>
    setEdit({ base: edit?.base ?? agent.newest.number, tools: next });
  const remove = (id: string, name: string) =>
    change(tools.filter((tool) => tool.serverId !== id || tool.name !== name));
  return (
    <div className="grid gap-4">
      <LeaveGuard draft={draft} />
      <p className="text-sm text-muted-foreground">
        {isPublic
          ? "This agent uses the same account in Shared and Only me. It uses the workspace default until you connect an agent account. A server that only this agent has needs its own account."
          : "Each person uses their own accounts. You see the tools available to you."}
      </p>
      <Loaded query={query}>
        {(servers) => {
          const accounts = new Map(servers.map((server) => [server.id, server.accounts[0]]));
          return (
            <>
              {servers.length ? (
                <Input
                  aria-label="Find a tool"
                  placeholder="Find a tool"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                />
              ) : (
                <EmptyState
                  icon={Server}
                  title="No MCP servers yet"
                  body="Add one for this agent here, or one for every agent under Connections."
                />
              )}
              {tools.map((tool) => {
                const account = accounts.get(tool.serverId);
                if (
                  account?.status === "ready" &&
                  account.tools.some(
                    (item) => item.name === tool.name && item.fingerprint === tool.fingerprint,
                  )
                ) {
                  return null;
                }
                return (
                  <div
                    key={tool.serverId + tool.name}
                    className="flex items-center justify-between gap-2 text-sm wrap-anywhere"
                  >
                    {account?.status === "reconnect"
                      ? "Reconnect " + account.label + " to use " + tool.name
                      : tool.name + " · Changed or unavailable"}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={save.isPending}
                      aria-label={"Remove " + tool.name}
                      onClick={() => remove(tool.serverId, tool.name)}
                    >
                      <X data-icon="inline-start" />
                      Remove
                    </Button>
                  </div>
                );
              })}
              {servers.map((server) => {
                const [account] = server.accounts;
                const list =
                  account?.tools.filter((tool) =>
                    (tool.name + " " + tool.description)
                      .toLowerCase()
                      .includes(filter.trim().toLowerCase()),
                  ) ?? [];
                return (
                  <Card key={server.id}>
                    <CardHeader>
                      <CardTitle className="wrap-anywhere">
                        <span className="flex flex-wrap items-center gap-2">
                          {server.name}
                          {server.agent ? <Badge variant="outline">Only this agent</Badge> : null}
                        </span>
                      </CardTitle>
                      <CardDescription className="wrap-anywhere">
                        {account?.owner.kind === "workspace"
                          ? "Workspace default · " +
                            account.label +
                            (account.status === "ready" ? "" : " · Reconnect needed")
                          : !account && isPublic && !server.agent
                            ? "No workspace default"
                            : server.address}
                      </CardDescription>
                      {server.agent && !edit ? (
                        <CardAction>
                          <RemoveServer server={server} />
                        </CardAction>
                      ) : null}
                    </CardHeader>
                    <CardContent>
                      <div className="grid gap-4">
                        {!edit ? (
                          <Account
                            server={server}
                            owner={isPublic ? { kind: "agent", agentId: agent.id } : { kind: "me" }}
                            title={isPublic ? "Agent account" : "Your account"}
                            onConnect={setSetup}
                          />
                        ) : null}
                        {account?.status === "ready" ? (
                          <ToolList
                            server={server}
                            list={list}
                            tools={tools}
                            filter={filter}
                            disabled={save.isPending}
                            change={change}
                          />
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </>
          );
        }}
      </Loaded>
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      <div className="flex flex-wrap gap-2">
        <PendingButton
          icon={Save}
          pending={save.isPending}
          disabled={!edit}
          onClick={() => {
            if (edit) {
              save.mutate(edit, {
                onSuccess: () => {
                  toast.success("Tools saved.");
                },
              });
            }
          }}
        >
          Save tools
        </PendingButton>
        {edit ? (
          <Button
            variant="outline"
            disabled={save.isPending}
            onClick={() => {
              setEdit(undefined);
              save.reset();
            }}
          >
            Discard changes
          </Button>
        ) : (
          <>
            <Button
              variant="outline"
              onClick={() => setSetup({ kind: "server", agentId: agent.id })}
            >
              <Plus data-icon="inline-start" />
              Add MCP server
            </Button>
            <LinkButton
              icon={Package}
              variant="outline"
              to={`${pluginsPath(workspaceId)}/new${audienceSearch({ kind: "agent", agentId: agent.id })}`}
            >
              Add plugin
            </LinkButton>
            <LinkButton
              icon={Plug}
              variant="outline"
              to={`/w/${workspaceId}/connections/mcp-servers`}
            >
              Connections
            </LinkButton>
          </>
        )}
      </div>
      {setup ? <ToolSignIn setup={setup} close={() => setSetup(undefined)} /> : null}
    </div>
  );
}

function ToolList({
  server,
  list,
  tools,
  filter,
  disabled,
  change,
}: {
  server: McpServer;
  list: ToolAccount["tools"];
  tools: ChosenTools;
  filter: string;
  disabled: boolean;
  change: (tools: ChosenTools) => void;
}) {
  if (!list.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {filter ? "No matching tools." : "This account offers no tools."}
      </p>
    );
  }
  const selected = new Map(
    tools
      .filter((tool) => tool.serverId === server.id)
      .map((tool) => [tool.name, tool.fingerprint]),
  );
  return (
    <ItemGroup className="max-h-96 overflow-auto">
      {list.map(({ name, fingerprint, description, readOnly }) => {
        const choose = (on: boolean) => {
          const rest = tools.filter((tool) => tool.serverId !== server.id || tool.name !== name);
          if (on) {
            rest.push({ serverId: server.id, name, fingerprint });
          }
          change(rest);
        };
        return (
          <Item key={name}>
            <ItemContent className="min-w-0">
              <ItemTitle className="wrap-anywhere">
                {name}
                <Badge variant="secondary">
                  {readOnly ? "Server says read-only" : "Changes possible"}
                </Badge>
              </ItemTitle>
              <ItemDescription className="wrap-anywhere">{description}</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Switch
                aria-label={name}
                checked={selected.get(name) === fingerprint}
                disabled={disabled}
                onCheckedChange={choose}
              />
            </ItemActions>
          </Item>
        );
      })}
    </ItemGroup>
  );
}

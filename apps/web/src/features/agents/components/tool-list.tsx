import type { Agent, ChosenTools, McpServer, ToolAccount } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Package, Plug, Plus, Save, Server, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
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
import { useSetAgentTools } from "@/features/agents/api/mutations";
import { describeServer, isOffered } from "@/features/agents/model/tools";
import { serversQuery } from "@/features/connections/api/queries";
import { Account, RemoveServer } from "@/features/connections/parts/server-account";
import { ToolSignIn } from "@/features/connections/parts/tool-sign-in";
import type { Setup } from "@/features/connections/parts/tool-sign-in";
import { audienceSearch, pluginsPath } from "@/features/skills/model/address";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function ToolList({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const workspaceId = workspace.id;
  const query = useQuery(serversQuery(workspaceId, agent.id));
  const [setup, setSetup] = useState<Setup>();
  const [filter, setFilter] = useState("");
  const [edit, setEdit] = useState<{ base: number; tools: ChosenTools }>();
  const tools = edit?.tools ?? agent.newest.tools;
  const save = useSetAgentTools(workspaceId, agent.id, () => {
    setEdit(undefined);
  });
  const draft = useFormDraft(edit !== undefined, "");
  const isPublic = agent.access.kind === "public";
  const change = (next: ChosenTools) =>
    setEdit({ base: edit?.base ?? agent.newest.number, tools: next });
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
                return isOffered(tool, account) ? null : (
                  <LostTool
                    key={tool.serverId + tool.name}
                    name={tool.name}
                    account={account}
                    isLocked={save.isPending}
                    onRemove={() => {
                      change(
                        tools.filter(
                          ({ serverId, name }) => serverId !== tool.serverId || name !== tool.name,
                        ),
                      );
                    }}
                  />
                );
              })}
              {servers.map((server) => (
                <ServerCard key={server.id} server={server} isPublic={isPublic} isEditing={!!edit}>
                  {edit ? null : (
                    <Account
                      server={server}
                      owner={isPublic ? { kind: "agent", agentId: agent.id } : { kind: "me" }}
                      title={isPublic ? "Agent account" : "Your account"}
                      onConnect={setSetup}
                    />
                  )}
                  <ServerTools
                    server={server}
                    tools={tools}
                    filter={filter}
                    disabled={save.isPending}
                    change={change}
                  />
                </ServerCard>
              ))}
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

/** A chosen tool that the agent cannot use now. */
const LostTool = ({
  name,
  account,
  isLocked,
  onRemove,
}: {
  name: string;
  account: ToolAccount | undefined;
  isLocked: boolean;
  onRemove: () => void;
}) => (
  <div className="flex items-center justify-between gap-2 text-sm wrap-anywhere">
    {account?.status === "reconnect"
      ? `Reconnect ${account.label} to use ${name}`
      : `${name} · Changed or unavailable`}
    <Button
      variant="outline"
      size="sm"
      disabled={isLocked}
      aria-label={"Remove " + name}
      onClick={onRemove}
    >
      <X data-icon="inline-start" />
      Remove
    </Button>
  </div>
);

const ServerCard = ({
  server,
  isPublic,
  isEditing,
  children,
}: {
  server: McpServer;
  isPublic: boolean;
  isEditing: boolean;
  children: ReactNode;
}) => (
  <Card>
    <CardHeader>
      <CardTitle className="wrap-anywhere">
        <span className="flex flex-wrap items-center gap-2">
          {server.name}
          {server.agent ? <Badge variant="outline">Only this agent</Badge> : null}
        </span>
      </CardTitle>
      <CardDescription className="wrap-anywhere">
        {describeServer(server, isPublic)}
      </CardDescription>
      {server.agent && !isEditing ? (
        <CardAction>
          <RemoveServer server={server} />
        </CardAction>
      ) : null}
    </CardHeader>
    <CardContent>
      <div className="grid gap-4">{children}</div>
    </CardContent>
  </Card>
);

function ServerTools({
  server,
  tools,
  filter,
  disabled,
  change,
}: {
  server: McpServer;
  tools: ChosenTools;
  filter: string;
  disabled: boolean;
  change: (tools: ChosenTools) => void;
}) {
  const [account] = server.accounts;
  if (account?.status !== "ready") {
    return null;
  }
  const list = account.tools.filter((tool) =>
    `${tool.name} ${tool.description}`.toLowerCase().includes(filter.trim().toLowerCase()),
  );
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

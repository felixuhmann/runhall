import type { AgentSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Bot, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { AgentState } from "@/components/agent-activity";
import { EmptyState, Loaded } from "@/components/feedback";
import { AgentFace } from "@/components/names";
import { NewAgentDialog } from "@/components/new-agent-dialog";
import { Screen } from "@/components/screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { useShell } from "@/hooks/use-shell";
import { agentPath, agentSettingsPath } from "@/lib/agents";
import { agentsQuery } from "@/lib/queries";

/** Agents this person can talk to, and those they can only change. */
export function Agents() {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const query = useQuery({ ...agentsQuery(workspace.id), refetchInterval: 5000 });
  const [isAdding, setIsAdding] = useState(false);
  const newAgent = (
    <Button
      size="sm"
      onClick={() => {
        setIsAdding(true);
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New agent
    </Button>
  );
  return (
    <Screen
      title="Agents"
      workspace={workspace.name}
      actions={query.data?.length === 0 ? null : newAgent}
    >
      <Loaded query={query}>
        {(agents) => {
          const usable = agents.filter(({ canUse }) => canUse);
          const others = agents.filter(({ canUse }) => !canUse);
          return agents.length === 0 ? (
            <EmptyState
              icon={Bot}
              title="No agents yet"
              body="An agent does one kind of work the way you want it, such as payroll questions or weekly reports. Tell it once how. A public one is for the team and reads with roles of its own. A private one is yours, to use and to share."
            >
              {newAgent}
            </EmptyState>
          ) : (
            <>
              {usable.length > 0 ? <AgentList agents={usable} /> : null}
              {others.length > 0 ? (
                // Without a column of its own width, one long word would widen the whole list.
                <section className="grid grid-cols-1 gap-3">
                  <div className="grid gap-1">
                    <h2 className="font-medium">Agents you can only change</h2>
                    <p className="text-sm text-muted-foreground">
                      You cannot talk to them, because they are private and not shared with you, or
                      read with a role you are not in. You can change or delete them.
                    </p>
                  </div>
                  <AgentList agents={others} />
                </section>
              ) : null}
            </>
          );
        }}
      </Loaded>
      <NewAgentDialog
        isOpen={isAdding}
        onOpenChange={setIsAdding}
        onCreated={({ id }) => void navigate(agentPath(workspace.id, id))}
      />
    </Screen>
  );
}

function AgentList({ agents }: { agents: Array<AgentSummary> }) {
  return (
    <ItemGroup>
      {agents.map((agent) => (
        <div key={agent.id} role="listitem">
          <AgentItem agent={agent} />
        </div>
      ))}
    </ItemGroup>
  );
}

function AgentItem({
  agent: { id, name, face, job, access, creator, canUse, isNewer, state },
}: {
  agent: AgentSummary;
}) {
  const { me, workspace } = useShell();
  return (
    <Item
      variant="outline"
      size="xs"
      render={
        <Link to={canUse ? agentPath(workspace.id, id) : agentSettingsPath(workspace.id, id)} />
      }
    >
      <ItemMedia>
        <AgentFace face={face} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full flex-wrap">
          <span className="max-w-full truncate">{name}</span>
          <Badge variant="outline">{access.kind === "public" ? "Public" : "Private"}</Badge>
          {isNewer ? <Badge variant="secondary">New version</Badge> : null}
          {canUse && state !== "idle" ? <AgentState state={state} /> : null}
        </ItemTitle>
        <ItemDescription>
          <span className="block truncate">{job}</span>
        </ItemDescription>
      </ItemContent>
      <span className="max-w-32 truncate text-xs text-muted-foreground sm:max-w-48">
        {creator.userId === me.user.id ? "Made by you" : `Made by ${creator.name}`}
      </span>
    </Item>
  );
}

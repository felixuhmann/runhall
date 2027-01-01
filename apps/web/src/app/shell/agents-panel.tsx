import type { Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Bot, Clock, Plus } from "lucide-react";
import { matchPath, useLocation, useParams } from "react-router";
import { NavItem, PanelGroup } from "@/components/common/panel-nav";
import { Button } from "@/components/ui/button";
import { SidebarContent } from "@/components/ui/sidebar";
import { agentsQuery } from "@/features/agents/api/queries";
import { agentPath, agentSettingsPath, agentsPath } from "@/features/agents/model/address";
import { AgentFace } from "@/features/people/parts/names";
import { routinesQuery } from "@/features/routines/api/queries";
import { needAttention, routinesPath } from "@/features/routines/model/routines";

/** Not while there are none. The middle offers it then. */
export function NewAgent({ workspace, onClick }: { workspace: Workspace; onClick: () => void }) {
  const { data: agents = [] } = useQuery(agentsQuery(workspace.id));
  return agents.some(({ canUse }) => canUse) ? (
    <Button variant="outline" size="sm" onClick={onClick}>
      <Plus aria-hidden data-icon="inline-start" />
      New agent
    </Button>
  ) : null;
}

/** Every agent, whatever is open. Those that this person can only change lead to their settings. */
export function AgentsPanel({ workspace }: { workspace: Workspace }) {
  const { agentId } = useParams();
  const { pathname } = useLocation();
  const { data: agents = [] } = useQuery({ ...agentsQuery(workspace.id), refetchInterval: 5000 });
  const { data: routines = [] } = useQuery(routinesQuery(workspace.id));
  const troubled = needAttention(routines).length;
  const isInRoutines = matchPath(`${routinesPath(workspace.id)}/*`, pathname) !== null;
  const usable = agents.filter(({ canUse }) => canUse);
  const others = agents.filter(({ canUse }) => !canUse);
  return (
    <SidebarContent>
      <PanelGroup>
        <NavItem
          to={agentsPath(workspace.id)}
          isActive={agentId === undefined && !isInRoutines}
          icon={<Bot aria-hidden />}
          label="All agents"
        />
        <NavItem
          to={routinesPath(workspace.id)}
          isActive={isInRoutines}
          icon={<Clock aria-hidden />}
          label="Routines"
          count={troubled > 0 ? troubled : undefined}
        />
      </PanelGroup>
      {usable.length > 0 ? (
        <PanelGroup title="Your agents" ref={showCurrent}>
          {usable.map(({ id, name, face, isNewer }) => (
            <NavItem
              key={id}
              to={agentPath(workspace.id, id)}
              icon={<AgentFace face={face} />}
              label={name}
              note={isNewer ? "New version" : undefined}
            />
          ))}
        </PanelGroup>
      ) : null}
      {others.length > 0 ? (
        <PanelGroup
          title="Agents you can only change"
          below={
            <p className="px-2 pt-1 text-xs text-muted-foreground">
              They are private and not shared with you, or read with a role you are not in.
            </p>
          }
        >
          {others.map(({ id, name, face }) => (
            <NavItem
              key={id}
              to={agentSettingsPath(workspace.id, id)}
              icon={<AgentFace face={face} />}
              label={name}
            />
          ))}
        </PanelGroup>
      ) : null}
    </SidebarContent>
  );
}

const showCurrent = (list: HTMLElement | null) =>
  list?.querySelector("[aria-current=page]")?.scrollIntoView({ block: "nearest" });

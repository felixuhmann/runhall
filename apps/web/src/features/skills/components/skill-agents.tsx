import type { AgentSummary, Skill } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loaded } from "@/components/common/feedback";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";
import { agentsQuery } from "@/features/agents/api/queries";
import { AgentFace } from "@/features/people/parts/names";
import { useSetSkillForAll, useSwitchSkill } from "@/features/skills/api/mutations";
import { agentsFor, describeAgents, switchOf } from "@/features/skills/model/agents";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function SkillAgents({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const query = useQuery(agentsQuery(workspace.id));
  const forAll = useSetSkillForAll(workspace.id, skill.id);
  return (
    <div className="grid grid-cols-1 gap-4">
      <p className="text-sm text-muted-foreground">{describeAgents(skill)}</p>
      {skill.isMine || skill.owner ? null : (
        <Item variant="outline">
          <ItemContent>
            <ItemTitle>Every agent</ItemTitle>
            <ItemDescription>Also agents that someone makes later.</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Switch
              aria-label="Every agent"
              checked={forAll.isPending ? forAll.variables : skill.forAll}
              disabled={skill.isArchived || forAll.isPending}
              onCheckedChange={(next) => {
                forAll.mutate(next, { onError: (error) => toast.error(explain(error)) });
              }}
            />
          </ItemActions>
        </Item>
      )}
      <Loaded query={query}>
        {(agents) => {
          const shown = agentsFor(skill, agents);
          return shown.length > 0 ? (
            <ItemGroup>
              {shown.map((agent) => (
                <AgentSwitch key={agent.id} skill={skill} agent={agent} />
              ))}
            </ItemGroup>
          ) : (
            <p className="text-sm text-muted-foreground">There is no agent that you can change.</p>
          );
        }}
      </Loaded>
    </div>
  );
}

function AgentSwitch({ skill, agent }: { skill: Skill; agent: AgentSummary }) {
  const { workspace } = useShell();
  const change = useSwitchSkill(workspace.id, skill.id, agent.id);
  const { isOn, isLocked, isUsed, note } = switchOf(skill, agent);
  return (
    <Item variant="outline" size="xs" role="listitem">
      <ItemMedia>
        <AgentFace face={agent.face} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">{agent.name}</ItemTitle>
        <ItemDescription>{note}</ItemDescription>
        {isUsed ? <SkillNeeds names={skill.requires} agentId={agent.id} /> : null}
      </ItemContent>
      <ItemActions>
        <Switch
          aria-label={agent.name}
          checked={change.isPending ? change.variables : isOn}
          disabled={isLocked || change.isPending}
          onCheckedChange={(next) => {
            change.mutate(next, { onError: (error) => toast.error(explain(error)) });
          }}
        />
      </ItemActions>
    </Item>
  );
}

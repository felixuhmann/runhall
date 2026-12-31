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
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function SkillAgents({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const query = useQuery(agentsQuery(workspace.id));
  const forAll = useSetSkillForAll(workspace.id, skill.id);
  return (
    <div className="grid grid-cols-1 gap-4">
      <p className="text-sm text-muted-foreground">
        {skill.owner
          ? `${skill.maker === skill.owner.id ? `${skill.owner.name} learned this, and no` : "No"} other agent works with it.${skill.canEdit ? " Make it a team skill to switch it on for others." : ""}`
          : skill.isMine
            ? "An agent with this skill switched on knows it in your own threads. Threads of others go on without it."
            : "An agent with this skill switched on knows it from the start and loads it when a task needs it. Any other agent can still find it by searching, and people can start it with /."}
      </p>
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
          const shown = agents.filter(
            // A skill of one person works only in their own threads.
            ({ id, canEdit, canUse }) =>
              skill.agents.some((agent) => agent.id === id) ||
              (canEdit && !skill.owner && (canUse || !skill.isMine)),
          );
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
  const isOn = skill.agents.some(({ id }) => id === agent.id);
  const isPublic = agent.access.kind === "public";
  const isRefused = skill.isMine && isPublic;
  const isMaker = skill.maker === agent.id;
  const isOwner = skill.owner?.id === agent.id;
  const toTakeAway = skill.canEdit ? " Archive the skill to take it away." : "";
  const note = isRefused
    ? "A public agent uses no skill that is only yours."
    : isMaker
      ? "Learned it, so it always has it." + toTakeAway
      : isOwner
        ? "It is only for this agent, so it always has it." + toTakeAway
        : agent.canEdit
          ? skill.forAll && !isOn
            ? "Has it, because every agent does."
            : isPublic
              ? "Public"
              : "Private"
          : "You cannot change this agent.";
  return (
    <Item variant="outline" size="xs" role="listitem">
      <ItemMedia>
        <AgentFace face={agent.face} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">{agent.name}</ItemTitle>
        <ItemDescription>{note}</ItemDescription>
        {!skill.isArchived && !isRefused && (isOn || skill.forAll || isMaker) ? (
          <SkillNeeds names={skill.requires} agentId={agent.id} />
        ) : null}
      </ItemContent>
      <ItemActions>
        <Switch
          aria-label={agent.name}
          checked={change.isPending ? change.variables : isOn}
          disabled={
            isMaker ||
            isOwner ||
            !agent.canEdit ||
            change.isPending ||
            (!isOn && (isRefused || skill.isArchived))
          }
          onCheckedChange={(next) => {
            change.mutate(next, { onError: (error) => toast.error(explain(error)) });
          }}
        />
      </ItemActions>
    </Item>
  );
}

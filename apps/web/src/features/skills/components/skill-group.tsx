import type { SkillSummary } from "@company/shared";
import { Blocks } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { skillPath } from "@/features/skills/model/address";
import { describeSource } from "@/features/skills/model/source";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";

export function SkillGroup({ title, skills }: { title: string; skills: Array<SkillSummary> }) {
  return skills.length > 0 ? (
    // Without a column of its own width, one long word would widen the whole list.
    <section aria-label={title} className="grid grid-cols-1 gap-3">
      <h2 className="font-medium">{title}</h2>
      <ItemGroup>
        {skills.map((skill) => (
          <div key={skill.id} role="listitem">
            <SkillItem skill={skill} />
            {skill.isArchived ? null : (
              <SkillNeeds names={skill.requires} agentId={skill.owner?.id ?? null} />
            )}
          </div>
        ))}
      </ItemGroup>
    </section>
  ) : null;
}

function SkillItem({ skill }: { skill: SkillSummary }) {
  const { id, name, description, forAll, agents, source, isArchived, owner, plugin } = skill;
  const { workspace } = useShell();
  const usedBy = owner
    ? `Only for ${owner.name}${skill.maker === owner.id ? ", which learned it" : ""}`
    : forAll
      ? "Every agent"
      : agents.length > 0 && (agents.length === 1 ? "1 agent" : `${agents.length} agents`);
  const hasUpdate = source.kind === "github" && source.latest !== null && !isArchived;
  return (
    <Item
      variant="outline"
      size="xs"
      render={<Link to={skillPath(workspace.id, id)} aria-label={name} />}
    >
      <ItemMedia>
        <Blocks aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full">
          <span className="truncate">{name}</span>
          {hasUpdate ? <Badge variant="secondary">New version</Badge> : null}
        </ItemTitle>
        <ItemDescription>
          <span className="block truncate">{description}</span>
        </ItemDescription>
        <p className="text-xs wrap-anywhere text-muted-foreground">
          {[describeSource(skill), plugin && `Plugin ${plugin.name}`, usedBy]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </ItemContent>
    </Item>
  );
}

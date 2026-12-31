import { Server } from "lucide-react";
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
import type { ServerProblem, ServerSkill } from "@/features/skills/model/server-skills";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";

export function ServerSkills({
  skills,
  problems,
}: {
  skills: Array<ServerSkill>;
  problems: Array<ServerProblem>;
}) {
  const { workspace } = useShell();
  if (skills.length + problems.length === 0) {
    return null;
  }
  return (
    <section aria-label="From servers" className="grid grid-cols-1 gap-3">
      <h2 className="font-medium">From servers</h2>
      <p className="text-sm text-muted-foreground">
        Only agents using a tool from the same account can read these skills.
      </p>
      {problems.map(({ id, from, problem }) => (
        <p key={id} className="text-sm wrap-anywhere text-muted-foreground">
          {from} · {problem}{" "}
          <Link to={`/w/${workspace.id}/connections/mcp-servers`} className="underline">
            MCP servers
          </Link>
        </p>
      ))}
      <ItemGroup>
        {skills.map(({ id, name, description, from, requires, agentId }) => (
          <div key={id} role="listitem">
            <Item variant="outline" size="xs">
              <ItemMedia>
                <Server aria-hidden />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="w-full">
                  <span className="truncate">{name}</span>
                  <Badge variant="secondary">Read only</Badge>
                </ItemTitle>
                <ItemDescription>
                  <span className="block wrap-anywhere">{description}</span>
                </ItemDescription>
                <p className="text-xs wrap-anywhere text-muted-foreground">{from}</p>
              </ItemContent>
            </Item>
            <SkillNeeds names={requires} agentId={agentId} />
          </div>
        ))}
      </ItemGroup>
    </section>
  );
}

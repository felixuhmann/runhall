import type { SkillSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Blocks, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { LinkButton } from "@/components/buttons";
import { EmptyState, Loaded } from "@/components/feedback";
import { Screen } from "@/components/screen";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { skillsQuery } from "@/lib/queries";
import { describeSource, matching, skillPath, skillsPath } from "@/lib/skills";
import { useShell } from "@/routes/shell";

/** The team's skills, this person's own and what public agents learned. */
export function Skills() {
  const { workspace } = useShell();
  const [query, setQuery] = useState("");
  return (
    <Screen
      title="Skills"
      workspace={workspace.name}
      actions={
        <LinkButton icon={Plus} size="sm" to={`${skillsPath(workspace.id)}/new`}>
          Add skill
        </LinkButton>
      }
    >
      <Loaded query={useQuery(skillsQuery(workspace.id))}>
        {(skills) => {
          if (skills.length === 0) {
            return (
              <EmptyState
                icon={Blocks}
                title="No skills yet"
                body="A skill says how one kind of task is done, such as a weekly report, with the files that belong to it. Write one, upload one or install one from GitHub. Agents load it when a task needs it, and people start it with /."
              />
            );
          }
          const found = matching(skills, query.trim().toLowerCase());
          const inUse = found.filter(({ isArchived }) => !isArchived);
          return (
            <>
              <Input
                type="search"
                aria-label="Find a skill"
                placeholder="Find a skill"
                value={query}
                onChange={({ target }) => {
                  setQuery(target.value);
                }}
              />
              <Group title="Team" skills={inUse.filter((it) => !it.isMine && !it.owner)} />
              <Group title="Mine" skills={inUse.filter(({ isMine }) => isMine)} />
              <Group title="Learned by agents" skills={inUse.filter(({ owner }) => owner)} />
              <Group title="Archived" skills={found.filter(({ isArchived }) => isArchived)} />
              {found.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing matches.</p>
              ) : null}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function Group({ title, skills }: { title: string; skills: Array<SkillSummary> }) {
  return skills.length > 0 ? (
    // Without a column of its own width, one long word would widen the whole list.
    <section aria-label={title} className="grid grid-cols-1 gap-3">
      <h2 className="font-medium">{title}</h2>
      <ItemGroup>
        {skills.map((skill) => (
          <div key={skill.id} role="listitem">
            <SkillItem skill={skill} />
          </div>
        ))}
      </ItemGroup>
    </section>
  ) : null;
}

function SkillItem({ skill }: { skill: SkillSummary }) {
  const { id, name, description, forAll, agents, source, isArchived, owner } = skill;
  const { workspace } = useShell();
  const usedBy = owner
    ? `Only ${owner.name}`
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
        <p className="text-xs text-muted-foreground">
          {[describeSource(skill), usedBy].filter(Boolean).join(" · ")}
        </p>
      </ItemContent>
    </Item>
  );
}

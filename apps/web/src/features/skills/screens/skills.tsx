import type { SkillSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Blocks, Plus, Server } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded, Loading } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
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
import { serversQuery } from "@/features/connections/api/queries";
import { skillsQuery } from "@/features/skills/api/queries";
import { skillPath, skillsPath } from "@/features/skills/model/address";
import { describeSource } from "@/features/skills/model/source";
import { matching } from "@/features/skills/model/typing";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";

/** The team's skills, this person's own and those that belong to one agent. */
export function Skills() {
  const { workspace } = useShell();
  const [query, setQuery] = useState("");
  const servers = useQuery(serversQuery(workspace.id));
  const accounts = (servers.data ?? []).flatMap((server) =>
    server.accounts.map((account) => ({
      ...account,
      title: server.name + " · " + account.label,
      agentId: server.agent?.id ?? null,
    })),
  );
  const matches = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase());
  const problems = accounts.filter(
    ({ title, skillProblem }) => skillProblem && matches(title + " " + skillProblem),
  );
  const remote = accounts.flatMap(({ skills, revision, title, agentId }) =>
    skills.map(({ name, description, requires }) => ({
      name,
      description,
      requires,
      title,
      agentId,
      id: revision + name,
    })),
  );
  const shown = remote.filter(({ name, description, title }) =>
    matches([name, description, title].join(" ")),
  );
  return (
    <Screen
      title="Skills"
      actions={
        <LinkButton icon={Plus} size="sm" to={`${skillsPath(workspace.id)}/new`}>
          Add skill
        </LinkButton>
      }
    >
      <p className="text-sm text-muted-foreground">
        A skill says how one kind of task is done, such as a weekly report, with the files that
        belong to it.
      </p>
      <Loaded query={useQuery(skillsQuery(workspace.id))}>
        {(skills) => {
          if (!skills.length && servers.isPending) {
            return <Loading />;
          }
          if (
            skills.length === 0 &&
            !remote.length &&
            !accounts.some((account) => account.skillProblem) &&
            !servers.error
          ) {
            return (
              <EmptyState
                icon={Blocks}
                title="No skills yet"
                body="Write one, upload one or install one from GitHub. Agents load it when a task needs it, and people start it with /."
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
              <Group title="For one agent" skills={inUse.filter(({ owner }) => owner)} />
              {servers.error ? <p>Could not load server skills.</p> : null}
              {shown.length + problems.length ? (
                <section aria-label="From servers" className="grid grid-cols-1 gap-3">
                  <h2 className="font-medium">From servers</h2>
                  <p className="text-sm text-muted-foreground">
                    Only agents using a tool from the same account can read these skills.
                  </p>
                  {problems.map(({ revision, title, skillProblem }) => (
                    <p key={revision} className="text-sm wrap-anywhere text-muted-foreground">
                      {title} · {skillProblem}{" "}
                      <Link to={`/w/${workspace.id}/connections/mcp-servers`} className="underline">
                        MCP servers
                      </Link>
                    </p>
                  ))}
                  <ItemGroup>
                    {shown.map(({ id, name, description, title, requires, agentId }) => (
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
                            <p className="text-xs wrap-anywhere text-muted-foreground">{title}</p>
                          </ItemContent>
                        </Item>
                        <SkillNeeds names={requires} agentId={agentId} />
                      </div>
                    ))}
                  </ItemGroup>
                </section>
              ) : null}
              <Group title="Archived" skills={found.filter(({ isArchived }) => isArchived)} />
              {found.length + shown.length + problems.length === 0 ? (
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

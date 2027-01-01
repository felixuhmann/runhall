import { useQuery } from "@tanstack/react-query";
import { Blocks, Plus } from "lucide-react";
import { useState } from "react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded, Loading } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Input } from "@/components/ui/input";
import { serversQuery } from "@/features/connections/api/queries";
import { skillsQuery } from "@/features/skills/api/queries";
import { ServerSkills } from "@/features/skills/components/server-skills";
import { SkillGroup } from "@/features/skills/components/skill-group";
import { skillsPath } from "@/features/skills/model/address";
import { skillsOf } from "@/features/skills/model/server-skills";
import { matching } from "@/features/skills/model/typing";
import { useShell } from "@/hooks/use-shell";

/** The team's skills, this person's own and those that belong to one agent. */
export function Skills() {
  const { workspace } = useShell();
  const [query, setQuery] = useState("");
  const servers = useQuery(serversQuery(workspace.id));
  const { skills: remote, problems: refused } = skillsOf(servers.data ?? []);
  const matches = (...texts: Array<string>) =>
    texts.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const problems = refused.filter(({ from, problem }) => matches(from, problem));
  const shown = remote.filter(({ name, description, from }) => matches(name, description, from));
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
          if (skills.length === 0 && !remote.length && !refused.length && !servers.error) {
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
              <SkillGroup title="Team" skills={inUse.filter((it) => !it.isMine && !it.owner)} />
              <SkillGroup title="Mine" skills={inUse.filter(({ isMine }) => isMine)} />
              <SkillGroup title="For one agent" skills={inUse.filter(({ owner }) => owner)} />
              {servers.error ? <p>Could not load server skills.</p> : null}
              <ServerSkills skills={shown} problems={problems} />
              <SkillGroup title="Archived" skills={found.filter(({ isArchived }) => isArchived)} />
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

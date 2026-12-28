import { isOpen, isOpenProject, issueStatus } from "@company/shared";
import type { Company, ProjectSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Box, Plus } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { LinkButton } from "@/components/buttons";
import { Loaded } from "@/components/feedback";
import { AssigneeIcon } from "@/components/issues/icons";
import { IssueLine } from "@/components/issues/issue-line";
import { NewIssueDialog } from "@/components/issues/new-issue-dialog";
import { AgentFace } from "@/components/names";
import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { ProjectProgress } from "@/components/projects/project-progress";
import { Health } from "@/components/projects/updates";
import { Button } from "@/components/ui/button";
import { useIssueList } from "@/hooks/use-issue-list";
import { useShell } from "@/hooks/use-shell";
import { customerPath } from "@/lib/customers";
import { formatDay, issuesPath, startIn } from "@/lib/issues";
import { projectPath } from "@/lib/projects";
import { projectsQuery } from "@/lib/queries";

const SHOWN = 5;
const openStatuses = issueStatus.options.filter(isOpen);

/** The first few of something, with ways to add one and to see all. */
function Few({
  title,
  count,
  add,
  onAdd,
  all,
  nothing,
  children,
}: {
  title: string;
  count: number;
  add: string;
  onAdd: () => void;
  /** Where all of them stand. */
  all: string;
  nothing: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-xl border text-sm">
      <div className="flex h-11 items-center gap-3 pr-2 pl-4">
        <h2 className="font-semibold">{title}</h2>
        <span className="text-muted-foreground tabular-nums">{count}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label={add}
          title={add}
          onClick={onAdd}
        >
          <Plus aria-hidden />
        </Button>
      </div>
      {count > 0 ? (
        <ul className="divide-y border-t">{children}</ul>
      ) : (
        <p className="border-t px-4 py-3 text-muted-foreground">{nothing}</p>
      )}
      {count > SHOWN ? (
        <div className="border-t px-1.5 py-1">
          <LinkButton icon={ArrowRight} variant="ghost" size="sm" to={all}>
            Show all {count}
          </LinkButton>
        </div>
      ) : null}
    </section>
  );
}

function ProjectLine({
  project: { id, name, latest, progress, targetOn, lead },
}: {
  project: ProjectSummary;
}) {
  const { workspace } = useShell();
  return (
    <li>
      <Link
        to={projectPath(workspace.id, { kind: "project", id })}
        title={name}
        className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 pr-3 pl-4 outline-none hover:bg-muted/40 focus-visible:bg-muted"
      >
        <Box aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-medium">{name}</span>
        <Health health={latest?.health} />
        <span className="ml-auto flex shrink-0 items-center gap-3">
          <span className="w-24">
            <ProjectProgress label={`Progress of ${name}`} progress={progress} />
          </span>
          {targetOn ? (
            <span className="text-muted-foreground">
              <span className="sr-only">Target </span>
              {formatDay(targetOn)}
            </span>
          ) : null}
          <span title={lead?.name}>
            <AssigneeIcon name={lead?.name} />
          </span>
          {lead ? <span className="sr-only">Lead {lead.name}</span> : null}
        </span>
      </Link>
    </li>
  );
}

/** What is being done for a company, on its first tab. Open projects come first. */
export function CompanyWork({ company: { id } }: { company: Company }) {
  const { me, workspace } = useShell();
  const [adding, setAdding] = useState<"project" | "issue" | null>(null);
  const projects = useQuery(projectsQuery(workspace.id));
  const { address, query, groups = [], agents, labels, projects: choices, pathOf } = useIssueList();
  const close = () => {
    setAdding(null);
  };
  return (
    <>
      <Loaded query={projects}>
        {(all) => {
          const own = all.filter(({ company }) => company?.id === id);
          const sorted = [
            ...own.filter(({ status }) => isOpenProject(status)),
            ...own.filter(({ status }) => !isOpenProject(status)),
          ];
          return (
            <Few
              title="Projects"
              count={own.length}
              add="New project"
              onAdd={() => {
                setAdding("project");
              }}
              all={`${customerPath(workspace.id, { kind: "company", id })}/projects`}
              nothing="No project has this company as its customer yet."
            >
              {sorted.slice(0, SHOWN).map((project) => (
                <ProjectLine key={project.id} project={project} />
              ))}
            </Few>
          );
        }}
      </Loaded>
      <Loaded query={query}>
        {() => {
          const open = groups.flatMap(({ issues }) =>
            issues.filter(({ status }) => isOpen(status)),
          );
          return (
            <Few
              title="Open issues"
              count={open.length}
              add="New issue"
              onAdd={() => {
                setAdding("issue");
              }}
              all={issuesPath(workspace.id, { fromCompany: id, status: openStatuses })}
              nothing="Nothing is open for this company."
            >
              {open.slice(0, SHOWN).map((issue) => {
                const agent = issue.agentId ? agents.get(issue.agentId) : undefined;
                return (
                  <IssueLine key={issue.id} issue={issue} address={address}>
                    {issue.dueOn ? (
                      <span className="text-muted-foreground max-sm:hidden">
                        <span className="sr-only">Due </span>
                        {formatDay(issue.dueOn)}
                      </span>
                    ) : null}
                    {agent ? (
                      <span title={agent.name}>
                        <AgentFace face={agent.face} />
                        <span className="sr-only">Agent {agent.name}</span>
                      </span>
                    ) : null}
                  </IssueLine>
                );
              })}
            </Few>
          );
        }}
      </Loaded>
      {adding === "project" ? (
        <NewProjectDialog kind="project" companyId={id} onClose={close} />
      ) : adding === "issue" ? (
        <NewIssueDialog
          start={startIn(address, me.user.id)}
          labels={labels}
          projects={choices}
          pathOf={pathOf}
          onClose={close}
        />
      ) : null}
    </>
  );
}

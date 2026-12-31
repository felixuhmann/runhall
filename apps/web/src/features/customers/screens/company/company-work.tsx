import { isOpen, isOpenProject } from "@company/shared";
import type { Company, ProjectSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Loaded } from "@/components/common/feedback";
import { Few, SHOWN } from "@/components/common/few";
import { customerPath } from "@/features/customers/model/address";
import { IssueLine } from "@/features/issues/components/issue-line";
import { NewIssueDialog } from "@/features/issues/components/new-issue-dialog";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import { issuesPath } from "@/features/issues/model/address";
import { openStatuses } from "@/features/issues/model/arrangement";
import { startIn } from "@/features/issues/model/start";
import { DueDay } from "@/features/issues/parts/due-day";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { AgentFace } from "@/features/people/parts/names";
import { projectsQuery } from "@/features/projects/api/queries";
import { NewProjectDialog } from "@/features/projects/components/new-project-dialog";
import { projectPath } from "@/features/projects/model/address";
import { Health } from "@/features/projects/parts/health";
import { ProjectProgress } from "@/features/projects/parts/project-progress";
import { useShell } from "@/hooks/use-shell";
import { formatDay } from "@/lib/format/time";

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
  const {
    address,
    query,
    groups = [],
    looker: { today },
    agents,
    labels,
    projects: choices,
    pathOf,
  } = useIssueList();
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
                    <span className="max-sm:hidden">
                      <DueDay issue={issue} today={today} />
                    </span>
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
      ) : null}
      {adding === "issue" ? (
        <NewIssueDialog
          start={startIn(address, { me: me.user.id, today })}
          labels={labels}
          projects={choices}
          pathOf={pathOf}
          onClose={close}
        />
      ) : null}
    </>
  );
}

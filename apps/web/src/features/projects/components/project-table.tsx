import { NO_CUSTOMER, leadName, noLead, projectStatusName } from "@company/shared";
import type { ObjectiveSummary, ProjectKind, ProjectSummary } from "@company/shared";
import { Box, Goal } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CustomerLink } from "@/features/customers/parts/customer-link";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { LatestHealth } from "@/features/projects/components/updates";
import { projectPath } from "@/features/projects/model/address";
import { countOf, countProjects, percentOf } from "@/features/projects/model/progress";
import { ProjectProgress } from "@/features/projects/parts/project-progress";
import { ProjectStatusIcon } from "@/features/projects/parts/project-status";
import { useShell } from "@/hooks/use-shell";
import { formatDay } from "@/lib/format/time";

type Row = ProjectSummary | ObjectiveSummary;

const countIssues = (count: number) => `${count} ${count === 1 ? "issue" : "issues"}`;

/** Projects, or objectives. What finds no column stands below the name. */
export function ProjectTable<It extends Row>({
  kind,
  rows,
  isOfCompany = false,
  menu,
}: {
  kind: ProjectKind;
  rows: Array<It>;
  /** On the page of a company nobody has to read who the customer is. */
  isOfCompany?: boolean;
  /** What can be done with a row here. */
  menu?: (row: It) => ReactNode;
}) {
  const hasCustomer = kind === "project" && !isOfCompany;
  return (
    <div className="@container">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-full">Name</TableHead>
            <TableHead className="hidden @2xl:table-cell">Health</TableHead>
            <TableHead>Status</TableHead>
            {hasCustomer ? (
              <TableHead className="hidden @4xl:table-cell">Customer</TableHead>
            ) : null}
            <TableHead className="hidden @4xl:table-cell">{leadName[kind]}</TableHead>
            <TableHead>Progress</TableHead>
            <TableHead className="hidden @4xl:table-cell">Target</TableHead>
            {kind === "project" ? (
              <TableHead className="hidden text-right @4xl:table-cell">Issues</TableHead>
            ) : null}
            {menu ? (
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <ProjectRow key={row.id} row={row} hasCustomer={hasCustomer} menu={menu?.(row)} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ProjectRow({
  row,
  hasCustomer,
  menu,
}: {
  row: Row;
  hasCustomer: boolean;
  menu: ReactNode;
}) {
  const { workspace } = useShell();
  const { kind, name, summary, status, lead, progress, targetOn, latest } = row;
  const Icon = kind === "project" ? Box : Goal;
  const isCounted = kind === "project" || progress.of > 0;
  const below = [
    ...(hasCustomer && kind === "project" && row.company ? [row.company.name] : []),
    lead ? `${leadName[kind]}: ${lead.name}` : noLead[kind],
    ...(targetOn ? [formatDay(targetOn)] : []),
    ...(kind === "project" ? [countIssues(row.issueCount)] : []),
  ];
  const parts =
    kind === "objective"
      ? countProjects(progress)
      : row.milestones.of > 0
        ? countOf(row.milestones, "milestone")
        : null;
  return (
    <TableRow>
      <TableCell className="w-full max-w-0">
        <Link
          to={projectPath(workspace.id, row)}
          title={name}
          className="flex min-w-0 items-center gap-3 rounded-md py-1 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{name}</span>
        </Link>
        {summary ? (
          <p title={summary} className="truncate pl-7 text-xs text-muted-foreground">
            {summary}
          </p>
        ) : null}
        <div className="pt-1 pl-7 whitespace-normal @2xl:hidden">
          <LatestHealth latest={latest} />
        </div>
        <p className="pl-7 text-xs wrap-anywhere whitespace-normal text-muted-foreground @4xl:hidden">
          {below.join(" · ")}
        </p>
      </TableCell>
      <TableCell className="hidden max-w-44 whitespace-normal @2xl:table-cell">
        <LatestHealth latest={latest} />
      </TableCell>
      <TableCell>
        <span title={projectStatusName[kind][status]} className="flex items-center gap-2">
          <ProjectStatusIcon status={status} />
          <span className="sr-only @lg:not-sr-only @lg:whitespace-nowrap">
            {projectStatusName[kind][status]}
          </span>
        </span>
      </TableCell>
      {hasCustomer && kind === "project" ? (
        <TableCell className="hidden @4xl:table-cell">
          {row.company ? (
            <CustomerLink kind="company" {...row.company} />
          ) : (
            <span className="text-muted-foreground">{NO_CUSTOMER}</span>
          )}
        </TableCell>
      ) : null}
      <TableCell className="hidden @4xl:table-cell">
        <span className="flex items-center gap-2">
          <AssigneeIcon name={lead?.name} />
          <span title={lead?.name} className="max-w-32 truncate">
            {lead?.name ?? noLead[kind]}
          </span>
        </span>
      </TableCell>
      <TableCell>
        {isCounted ? (
          <span className="flex items-center gap-2">
            <span className="hidden w-24 @lg:block">
              <ProjectProgress
                label={`Progress of ${name}`}
                progress={progress}
                {...(kind === "objective" ? { words: countProjects(progress) } : null)}
              />
            </span>
            <span className="w-10 text-right text-muted-foreground tabular-nums">
              {percentOf(progress)} %
            </span>
          </span>
        ) : null}
        {parts ? (
          <p className="text-xs whitespace-normal text-muted-foreground tabular-nums">{parts}</p>
        ) : null}
      </TableCell>
      <TableCell className="hidden @4xl:table-cell">
        {targetOn ? formatDay(targetOn) : "–"}
      </TableCell>
      {kind === "project" ? (
        <TableCell className="hidden text-right @4xl:table-cell">
          <span className="text-muted-foreground tabular-nums">{row.issueCount}</span>
        </TableCell>
      ) : null}
      {menu ? <TableCell>{menu}</TableCell> : null}
    </TableRow>
  );
}

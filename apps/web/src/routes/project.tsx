import { TRASH_DAYS, endpoints } from "@company/shared";
import type { Objective, Project, ProjectKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import { BookOpen, Link2, MoreHorizontal, SquarePen, Trash2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { IssueLayout } from "@/components/editor/issue-layout";
import { EmptyState, ErrorText, Loading, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { ProjectActivity } from "@/components/projects/activity";
import { ProjectLinks } from "@/components/projects/links";
import { ProjectMilestones } from "@/components/projects/milestones";
import { ProjectProperties } from "@/components/projects/properties";
import { RestoreProject } from "@/components/projects/restore-project";
import { ObjectiveProgress, ServedBy } from "@/components/projects/served-by";
import { ProjectTitle } from "@/components/projects/title";
import { LatestUpdate, Updates, WriteUpdate } from "@/components/projects/updates";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIssueList } from "@/hooks/use-issue-list";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api";
import { isUnsaved, subscribe } from "@/lib/leaving";
import { explain } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { objectivesPath, projectPath, projectsPath } from "@/lib/projects";
import type { Target } from "@/lib/projects";
import {
  objectiveQuery,
  pageQuery,
  projectQuery,
  trashedProjectsQuery,
  useChange,
} from "@/lib/queries";
import { IssueView } from "@/routes/issues";
import { PageBody } from "@/routes/page";
import { LoadedScreen } from "@/routes/shell";

type Tab = "overview" | "issues" | "updates";
type It = Project | Objective;

export function ProjectScreen({ tab }: { tab: Tab }) {
  const { workspace } = useShell();
  const { projectId = "" } = useParams();
  return (
    <Shown
      kind="project"
      id={projectId}
      query={useKept(useQuery(projectQuery(workspace.id, projectId)))}
    >
      {(project) =>
        tab === "issues" ? (
          <ProjectIssues key={project.id} project={project} />
        ) : (
          <Frame key={project.id} project={project} tab={tab}>
            <Overview
              project={project}
              properties={
                <>
                  <ProjectMilestones project={project} />
                  <ProjectLinks project={project} />
                </>
              }
            />
          </Frame>
        )
      }
    </Shown>
  );
}

export function ObjectiveScreen({ tab }: { tab: Exclude<Tab, "issues"> }) {
  const { workspace } = useShell();
  const { objectiveId = "" } = useParams();
  return (
    <Shown
      kind="objective"
      id={objectiveId}
      query={useKept(useQuery(objectiveQuery(workspace.id, objectiveId)))}
    >
      {(objective) => (
        <Frame key={objective.id} project={objective} tab={tab}>
          <Overview project={objective} properties={<ObjectiveProgress objective={objective} />}>
            <ServedBy objective={objective} />
          </Overview>
        </Frame>
      )}
    </Shown>
  );
}

/**
 * A dialog with words that are saved nowhere stays when the project is gone, so that its writer can
 * still use them. It is asked together with the query, because what a component gets from above can
 * be older than the draft that was just saved.
 */
function useKept<Data>(query: UseQueryResult<Data>) {
  const hasDraft = useSyncExternalStore(subscribe, isUnsaved);
  return hasDraft && query.data !== undefined ? { ...query, error: null } : query;
}

function Shown<Data>({
  kind,
  id,
  query,
  children,
}: Target & {
  query: Pick<UseQueryResult<Data>, "data" | "error" | "isFetching" | "refetch">;
  children: (data: Data) => ReactNode;
}) {
  const { workspace } = useShell();
  if (codeOf(query.error) === "not_found") {
    return <Missing kind={kind} id={id} />;
  }
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {children}
    </LoadedScreen>
  );
}

const inTrash: Record<ProjectKind, string> = {
  project: "Its issues and pages are still where they were.",
  objective: "Its projects and its home page are still where they were.",
};

/** What is in Trash can come back. The rest is out of reach. */
function Missing({ kind, id }: Target) {
  const { workspace } = useShell();
  const { data, isPending } = useQuery(trashedProjectsQuery(workspace.id));
  const trashed = data?.find((each) => each.id === id && each.kind === kind);
  return (
    <Screen>
      {trashed ? (
        <EmptyState
          icon={Trash2}
          title={<Heading title={`${trashed.name} is in Trash`} />}
          body={inTrash[kind]}
        >
          <RestoreProject project={trashed} />
        </EmptyState>
      ) : isPending ? (
        <Loading />
      ) : (
        <Unavailable workspace={workspace} />
      )}
    </Screen>
  );
}

const listOf = (workspaceId: string, kind: ProjectKind) =>
  kind === "project"
    ? { label: "Projects", to: projectsPath(workspaceId) }
    : { label: "Objectives", to: objectivesPath(workspaceId) };

const tabs: Record<ProjectKind, Array<{ value: Tab; label: string }>> = {
  project: [
    { value: "overview", label: "Overview" },
    { value: "issues", label: "Issues" },
    { value: "updates", label: "Updates" },
  ],
  objective: [
    { value: "overview", label: "Overview" },
    { value: "updates", label: "Updates" },
  ],
};

function ProjectTabs({ project, tab }: { project: It; tab: Tab }) {
  const { workspace } = useShell();
  const base = projectPath(workspace.id, project);
  return (
    <Tabs value={tab} className="mx-4 mb-3">
      <TabsList>
        {tabs[project.kind].map(({ value, label }) => (
          <TabsTrigger
            key={value}
            value={value}
            nativeButton={false}
            render={<Link to={value === "overview" ? base : `${base}/${value}`} />}
          >
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

function ProjectIssues({ project }: { project: Project }) {
  const { workspace } = useShell();
  return (
    <IssueView
      list={useIssueList()}
      frame={{
        title: project.name,
        trail: [listOf(workspace.id, "project")],
        tabs: <ProjectTabs project={project} tab="issues" />,
      }}
    />
  );
}

/** The bar and the tabs around the first tab, which is `children`, or around the updates. */
function Frame({ project, tab, children }: { project: It; tab: Tab; children: ReactNode }) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={project.name}
      workspace={workspace.name}
      trail={[listOf(workspace.id, project.kind)]}
      actions={
        <>
          <Actions project={project} />
          <WriteUpdate project={project} />
        </>
      }
      tools={<ProjectTabs project={project} tab={tab} />}
    >
      {tab === "overview" ? (
        children
      ) : (
        <div className="h-full overflow-y-auto border-t">
          <div className="mx-auto max-w-3xl px-4 pt-4 pb-16 md:px-8 md:pt-8">
            <Updates project={project} />
          </div>
        </div>
      )}
    </Screen>
  );
}

function Overview({
  project,
  properties,
  children,
}: {
  project: It;
  properties: ReactNode;
  children?: ReactNode;
}) {
  return (
    <IssueLayout
      text={
        <>
          <ProjectTitle project={project} />
          <LatestUpdate project={project} />
          {children}
          {project.home ? <Home key={project.home.id} home={project.home} /> : null}
        </>
      }
      properties={
        <>
          <ProjectProperties project={project} />
          {properties}
        </>
      }
      activity={<ProjectActivity project={project} />}
    />
  );
}

/** The text of the home page. Whoever loses access to it sees nothing here. */
function Home({ home: { id, title } }: { home: NonNullable<Project["home"]> }) {
  const { workspace } = useShell();
  const { data: page, error } = useQuery({
    ...pageQuery(workspace.id, id),
    refetchInterval: 5000,
  });
  return codeOf(error) === "not_found" ? null : (
    <section aria-label="Home page" className="mt-4 grid gap-3">
      <div className="flex items-center gap-2">
        <BookOpen aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 flex-1 font-semibold">Home page</h2>
        <LinkButton
          icon={SquarePen}
          variant="ghost"
          size="sm"
          title={`Open ${title}`}
          to={pagePath(workspace.id, id)}
        >
          Edit
        </LinkButton>
      </div>
      {page ? (
        <PageBody text={page.body} />
      ) : error ? (
        <ErrorText>{explain(error)}</ErrorText>
      ) : (
        <Loading />
      )}
    </section>
  );
}

const stays: Record<ProjectKind, string> = {
  project: "Its issues stay, without a project. Its home page stays in the company brain.",
  objective: "Its projects stay. Its home page stays in the company brain.",
};

function Actions({ project: { kind, id, name } }: { project: It }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isTrashing, setIsTrashing] = useState(false);
  const trash = useChange(workspace.id, () =>
    kind === "project"
      ? call(endpoints.trashProject, { workspaceId: workspace.id, projectId: id }, null)
      : call(endpoints.trashObjective, { workspaceId: workspace.id, objectiveId: id }, null),
  );
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Copy link"
        title="Copy link"
        onClick={() =>
          void navigator.clipboard
            .writeText(location.origin + projectPath(workspace.id, { kind, id }))
            .then(() => toast.success("Link copied."))
        }
      >
        <Link2 aria-hidden />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              setIsTrashing(true);
            }}
          >
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Confirm
        isOpen={isTrashing}
        onOpenChange={setIsTrashing}
        icon={Trash2}
        title={`Move ${name} to Trash?`}
        body={`${stays[kind]} You can restore the ${kind} for ${TRASH_DAYS} days.`}
        action="Move to Trash"
        mutation={trash}
        onDone={() => {
          toast.success(`${name} is in Trash.`);
          void navigate(listOf(workspace.id, kind).to, { replace: true });
        }}
      />
    </>
  );
}

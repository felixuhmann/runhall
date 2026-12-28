import { TRASH_DAYS, endpoints } from "@company/shared";
import type { Project } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Link2, MoreHorizontal, SquarePen, Trash2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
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
import { ProjectTitle } from "@/components/projects/title";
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
import { projectPath, projectsPath } from "@/lib/projects";
import { pageQuery, projectQuery, trashedProjectsQuery, useChange } from "@/lib/queries";
import { IssueView } from "@/routes/issues";
import { PageBody } from "@/routes/page";
import { LoadedScreen } from "@/routes/shell";

type Tab = "overview" | "issues";

export function ProjectScreen({ tab }: { tab: Tab }) {
  const { workspace } = useShell();
  const { projectId = "" } = useParams();
  const query = useQuery(projectQuery(workspace.id, projectId));
  const hasDraft = useSyncExternalStore(subscribe, isUnsaved);
  // A dialog with words that are saved nowhere stays, so that its writer can still use them.
  const isKept = hasDraft && query.data !== undefined;
  if (codeOf(query.error) === "not_found" && !isKept) {
    return <MissingProject projectId={projectId} />;
  }
  return (
    <LoadedScreen query={isKept ? { ...query, error: null } : query} workspace={workspace}>
      {(project) =>
        tab === "issues" ? (
          <ProjectIssues key={project.id} project={project} />
        ) : (
          <Overview key={project.id} project={project} />
        )
      }
    </LoadedScreen>
  );
}

/** A project in Trash can come back. The rest is out of reach. */
function MissingProject({ projectId }: { projectId: string }) {
  const { workspace } = useShell();
  const { data, isPending } = useQuery(trashedProjectsQuery(workspace.id));
  const trashed = data?.find(({ id }) => id === projectId);
  return (
    <Screen>
      {trashed ? (
        <EmptyState
          icon={Trash2}
          title={<Heading title={`${trashed.name} is in Trash`} />}
          body="Its issues and pages are still where they were."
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

const trailTo = (workspaceId: string) => [{ label: "Projects", to: projectsPath(workspaceId) }];

function ProjectTabs({ projectId, tab }: { projectId: string; tab: Tab }) {
  const { workspace } = useShell();
  const base = projectPath(workspace.id, projectId);
  return (
    <Tabs value={tab} className="mx-4 mb-3">
      <TabsList>
        <TabsTrigger value="overview" nativeButton={false} render={<Link to={base} />}>
          Overview
        </TabsTrigger>
        <TabsTrigger value="issues" nativeButton={false} render={<Link to={`${base}/issues`} />}>
          Issues
        </TabsTrigger>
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
        trail: trailTo(workspace.id),
        tabs: <ProjectTabs projectId={project.id} tab="issues" />,
      }}
    />
  );
}

function Overview({ project }: { project: Project }) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={project.name}
      workspace={workspace.name}
      trail={trailTo(workspace.id)}
      actions={<Actions project={project} />}
      tools={<ProjectTabs projectId={project.id} tab="overview" />}
    >
      <IssueLayout
        text={
          <>
            <ProjectTitle project={project} />
            {project.home ? <Home key={project.home.id} home={project.home} /> : null}
          </>
        }
        properties={
          <>
            <ProjectProperties project={project} />
            <ProjectMilestones project={project} />
            <ProjectLinks project={project} />
          </>
        }
        activity={<ProjectActivity project={project} />}
      />
    </Screen>
  );
}

/** The text of the page that is the home of the project. Whoever loses access to it sees nothing here. */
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

function Actions({ project: { id: projectId, name } }: { project: Project }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isTrashing, setIsTrashing] = useState(false);
  const trash = useChange(workspace.id, () =>
    call(endpoints.trashProject, { workspaceId: workspace.id, projectId }, null),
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
            .writeText(location.origin + projectPath(workspace.id, projectId))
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
        body={`Its issues stay, without a project. Its home page stays in the company brain. You can restore the project for ${TRASH_DAYS} days.`}
        action="Move to Trash"
        mutation={trash}
        onDone={() => {
          toast.success(`${name} is in Trash.`);
          void navigate(projectsPath(workspace.id), { replace: true });
        }}
      />
    </>
  );
}

import type { Me, Workspace, WorkspaceKind } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { BookText, ChevronDown, Inbox, Settings2, Users } from "lucide-react";
import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from "react-router";
import { AccountFrame, SignOut } from "@/components/account-frame";
import { Boundary } from "@/components/boundary";
import { Avatar, WorkspaceTile } from "@/components/brand";
import { Broken, Loaded, Unavailable } from "@/components/feedback";
import { describeAccess } from "@/lib/messages";
import { dropWorkspaces, workspaceQuery } from "@/lib/queries";

interface ShellContext {
  me: Me;
  workspace: Workspace;
}

export const useShell = () => useOutletContext<ShellContext>();

const destinations: Array<{
  path: string;
  label: string;
  icon: LucideIcon;
  kinds: Array<WorkspaceKind>;
  group: "work" | "manage";
}> = [
  { path: "inbox", label: "Inbox", icon: Inbox, kinds: ["team", "private"], group: "work" },
  { path: "brain", label: "Company brain", icon: BookText, kinds: ["team"], group: "work" },
  { path: "brain", label: "Brain", icon: BookText, kinds: ["private"], group: "work" },
  { path: "teammates", label: "Teammates", icon: Users, kinds: ["team"], group: "manage" },
  {
    path: "settings",
    label: "Settings",
    icon: Settings2,
    kinds: ["team", "private"],
    group: "manage",
  },
];

/** Remounts for each workspace, so no state or data of the last one carries over. */
export function WorkspaceRoute({ me }: { me: Me }) {
  const { workspaceId = "" } = useParams();
  return <Shell key={workspaceId} me={me} workspaceId={workspaceId} />;
}

function Shell({ me, workspaceId }: { me: Me; workspaceId: string }) {
  const client = useQueryClient();
  const { pathname } = useLocation();
  const query = useQuery(workspaceQuery(workspaceId));

  useEffect(() => {
    dropWorkspaces(client, workspaceId);
  }, [client, workspaceId]);

  // Each move inside the workspace checks that this person still belongs to it.
  useEffect(() => {
    void client.invalidateQueries({ queryKey: workspaceQuery(workspaceId).queryKey });
  }, [client, workspaceId, pathname]);

  return (
    <Loaded query={query} frame={(state) => <AccountFrame me={me}>{state}</AccountFrame>}>
      {(workspace) => (
        <div className="min-h-dvh md:flex">
          <Sidebar me={me} workspace={workspace} />
          <Outlet context={{ me, workspace } satisfies ShellContext} />
        </div>
      )}
    </Loaded>
  );
}

/** The main column of a screen. If the screen breaks, everything around it stays. */
export function Screen() {
  const { pathname } = useLocation();
  return (
    <main className="min-w-0 grow px-4 py-8 md:px-10 md:py-11 lg:px-27">
      <div className="max-w-page">
        <Boundary resetKey={pathname} fallback={(retry) => <Broken retry={retry} />}>
          <Outlet context={useShell()} />
        </Boundary>
      </div>
    </main>
  );
}

function Sidebar({ me, workspace }: ShellContext) {
  return (
    <aside className="flex flex-wrap items-center gap-2 border-b border-border bg-sidebar p-3 md:sticky md:top-0 md:h-dvh md:w-sidebar md:shrink-0 md:flex-col md:flex-nowrap md:items-stretch md:gap-6 md:overflow-y-auto md:border-r md:border-b-0 md:py-5">
      <Link
        to={`/workspaces?from=${workspace.id}`}
        className="flex min-w-0 grow items-center gap-2.5 rounded-lg px-2 py-1 hover:bg-selected md:grow-0"
      >
        <WorkspaceTile workspace={workspace} />
        <span className="min-w-0 grow truncate text-heading">{workspace.name}</span>
        <span className="sr-only">Switch workspace</span>
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      </Link>
      <nav
        aria-label="Workspace"
        className="order-last flex w-full grow flex-wrap gap-1 md:order-none md:flex-col md:justify-between"
      >
        {(["work", "manage"] as const).map((section) => (
          <ul key={section} className="flex flex-wrap gap-1 md:flex-col">
            {destinations.map(({ path, label, icon: Icon, kinds, group }) =>
              group === section && kinds.includes(workspace.kind) ? (
                <li key={path}>
                  <NavLink
                    to={`/w/${workspace.id}/${path}`}
                    className="flex min-h-9 items-center gap-3 rounded-lg px-3.5 text-nav text-secondary hover:bg-selected aria-[current=page]:bg-selected aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
                  >
                    <Icon aria-hidden className="size-4.5" />
                    {label}
                  </NavLink>
                </li>
              ) : null,
            )}
          </ul>
        ))}
      </nav>
      <div className="flex min-w-0 flex-wrap items-center gap-3 md:border-t md:border-border md:px-2 md:pt-5">
        <Avatar name={me.user.name} self />
        <div className="hidden min-w-0 grow text-sm md:block">
          <p className="truncate font-semibold">{me.user.name}</p>
          <p className="text-muted">{describeAccess(workspace)}</p>
        </div>
        <SignOut />
      </div>
    </aside>
  );
}

export function TeamOnly() {
  const context = useShell();
  return context.workspace.kind === "team" ? (
    <Outlet context={context} />
  ) : (
    <Unavailable workspace={context.workspace} />
  );
}

export function UnknownScreen() {
  const { workspace } = useShell();
  return <Unavailable workspace={workspace} />;
}

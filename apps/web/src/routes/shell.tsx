import type { Me, Workspace } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect } from "react";
import type { ComponentProps } from "react";
import { Outlet, useLocation, useOutletContext, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { AccountFrame } from "@/components/account-frame";
import { Boundary } from "@/components/boundary";
import { Broken, Loaded, Unavailable } from "@/components/feedback";
import { KeptText } from "@/components/kept-text";
import { Screen } from "@/components/screen";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { dropWorkspaces, workspaceQuery } from "@/lib/queries";
import { useSidebarWidth } from "@/lib/sidebar-width";

interface ShellContext {
  me: Me;
  workspace: Workspace;
}

export const useShell = () => useOutletContext<ShellContext>();

/** Remounts for each workspace, so no state or data of the last one carries over. */
export function WorkspaceRoute({ me }: { me: Me }) {
  const { workspaceId = "" } = useParams();
  return <Shell key={workspaceId} me={me} workspaceId={workspaceId} />;
}

function useSignInNotice() {
  const [params, change] = useSearchParams();
  useEffect(() => {
    const status = params.get("sign-in");
    if (!status) {
      return;
    }
    if (status === "connected") {
      toast.success("Account connected.", { id: "tool-sign-in" });
    } else {
      toast.error("Sign-in did not finish. Your account has not changed.", { id: "tool-sign-in" });
    }
    const next = new URLSearchParams(params);
    next.delete("sign-in");
    void change(next, { replace: true });
  }, [params, change]);
}

function Shell({ me, workspaceId }: { me: Me; workspaceId: string }) {
  useSignInNotice();
  const client = useQueryClient();
  const { pathname } = useLocation();
  const query = useQuery(workspaceQuery(workspaceId));
  const [width, setWidth] = useSidebarWidth();

  useEffect(() => {
    dropWorkspaces(client, workspaceId);
  }, [client, workspaceId]);

  // Each move inside the workspace checks that this person still belongs to it.
  useEffect(() => {
    void client.invalidateQueries({ queryKey: workspaceQuery(workspaceId).queryKey });
  }, [client, workspaceId, pathname]);

  return (
    <Loaded
      query={query}
      frame={(state) => (
        <AccountFrame me={me}>
          {state}
          <KeptText />
        </AccountFrame>
      )}
    >
      {(workspace) => (
        <SidebarProvider
          defaultOpen={!document.cookie.includes("sidebar_state=false")}
          style={{ "--sidebar-width": `${width}px`, "--sidebar-width-icon": "3.5rem" }}
        >
          <AppSidebar me={me} workspace={workspace} width={width} onWidthChange={setWidth} />
          <SidebarInset className="h-svh min-w-0 overflow-hidden md:h-[calc(100svh-1rem)] md:border md:border-sidebar-border md:peer-data-[state=expanded]:border-l-0 md:peer-data-[variant=inset]:shadow-none md:peer-data-[variant=inset]:peer-data-[state=expanded]:rounded-l-none">
            {/* If a screen breaks, everything around it stays. */}
            <Boundary
              resetKey={pathname}
              fallback={(retry) => (
                <Screen>
                  <Broken retry={retry} />
                </Screen>
              )}
            >
              <Suspense fallback={<Screen>{null}</Screen>}>
                <Outlet context={{ me, workspace } satisfies ShellContext} />
              </Suspense>
            </Boundary>
          </SidebarInset>
        </SidebarProvider>
      )}
    </Loaded>
  );
}

/** `Loaded` for a whole screen. The bar above stays while there is nothing to show. */
export function LoadedScreen<Data>(props: Omit<ComponentProps<typeof Loaded<Data>>, "frame">) {
  return <Loaded {...props} frame={(state) => <Screen>{state}</Screen>} />;
}

export function UnknownScreen() {
  const { workspace } = useShell();
  return (
    <Screen>
      <Unavailable workspace={workspace} />
    </Screen>
  );
}

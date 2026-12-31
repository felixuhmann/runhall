import type { Me } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useLocation, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { AppSidebar } from "@/app/shell/app-sidebar";
import { Loaded } from "@/components/common/feedback";
import { KeptText } from "@/components/common/kept-text";
import { ShellOutlet } from "@/components/common/loaded-screen";
import { ScreenEnd } from "@/components/common/screen";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { dropWorkspaces } from "@/features/account/api/session";
import { AccountFrame } from "@/features/account/parts/account-frame";
import { ThreadsButton } from "@/features/threads/parts/threads-button";
import { workspaceQuery } from "@/features/workspace/api/queries";
import { CHAT_PX, SIDEBAR, THREADS, usePanel } from "@/hooks/use-panel";
import { ShellContext } from "@/hooks/use-shell";
import { useIsWide } from "@/hooks/use-wide";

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
    change(next, { replace: true });
  }, [params, change]);
}

function Shell({ me, workspaceId }: { me: Me; workspaceId: string }) {
  useSignInNotice();
  const client = useQueryClient();
  const { pathname } = useLocation();
  const query = useQuery(workspaceQuery(workspaceId));
  // Where the threads can stand beside the chat, they need room too.
  const panel = usePanel(SIDEBAR, useIsWide() ? CHAT_PX + THREADS.min : CHAT_PX);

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
        <ShellContext value={{ me, workspace }}>
          <SidebarProvider
            ref={panel.space}
            open={panel.isOpen}
            onOpenChange={panel.setIsOpen}
            style={{ "--sidebar-width": `${panel.width}px`, "--sidebar-width-icon": "3.5rem" }}
          >
            <AppSidebar me={me} workspace={workspace} panel={panel} />
            <SidebarInset className="h-svh min-w-0 overflow-hidden md:h-[calc(100svh-1rem)] md:border md:border-sidebar-border md:peer-data-[state=expanded]:border-l-0 md:peer-data-[variant=inset]:shadow-none md:peer-data-[variant=inset]:peer-data-[state=expanded]:rounded-l-none">
              <ScreenEnd value={<ThreadsButton />}>
                <ShellOutlet />
              </ScreenEnd>
            </SidebarInset>
          </SidebarProvider>
        </ShellContext>
      )}
    </Loaded>
  );
}

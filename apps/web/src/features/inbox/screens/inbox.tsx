import { useQuery } from "@tanstack/react-query";
import { Inbox } from "lucide-react";
import { Navigate } from "react-router";
import { EmptyState } from "@/components/common/feedback";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { inboxQuery } from "@/features/inbox/api/queries";
import { inboxPath, nextPath } from "@/features/inbox/model/inbox";
import { useShell } from "@/hooks/use-shell";

/** Leads to the first entry, so that one after another is done without a list in between. */
export function InboxScreen() {
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query}>
      {(inbox) => {
        const first = nextPath(workspace.id, inbox, inboxPath(workspace.id));
        return first === inboxPath(workspace.id) ? (
          <Screen title="Inbox">
            <EmptyState
              icon={Inbox}
              title="You are all caught up"
              body="Nothing needs your attention right now."
            />
          </Screen>
        ) : (
          <Navigate to={first} replace />
        );
      }}
    </LoadedScreen>
  );
}

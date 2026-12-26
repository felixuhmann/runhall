import { SEAT_LIMIT, can } from "@company/shared";
import { ArrowRight, Inbox, UserPlus, Users } from "lucide-react";
import { Navigate } from "react-router";
import { LinkButton } from "@/components/buttons";
import { EmptyState } from "@/components/feedback";
import { Screen } from "@/components/screen";
import { useShell } from "@/routes/shell";

export function InboxScreen() {
  const { workspace } = useShell();
  return (
    <Screen title="Inbox" workspace={workspace.name}>
      <EmptyState
        icon={Inbox}
        title="You are all caught up"
        body="Nothing needs your attention right now."
      />
    </Screen>
  );
}

export function Welcome() {
  const { workspace } = useShell();
  if (!can(workspace.role, "people.manage")) {
    return <Navigate to={`/w/${workspace.id}/inbox`} replace />;
  }
  return (
    <Screen title={`Welcome to ${workspace.name}`} workspace={workspace.name}>
      <EmptyState
        icon={Users}
        title="Your workspace is ready"
        body={`Invite the people you work with. Up to ${SEAT_LIMIT - 1} can join you.`}
      >
        <div className="flex flex-wrap justify-center gap-2">
          <LinkButton icon={UserPlus} to={`/w/${workspace.id}/settings/members?invite=true`}>
            Invite people
          </LinkButton>
          <LinkButton icon={ArrowRight} to={`/w/${workspace.id}/inbox`} variant="outline">
            Skip for now
          </LinkButton>
        </div>
      </EmptyState>
    </Screen>
  );
}

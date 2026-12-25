import { SEAT_LIMIT, can } from "@company/shared";
import { ArrowRight, Inbox, UserPlus, Users } from "lucide-react";
import { Navigate } from "react-router";
import { LinkButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useShell } from "@/routes/shell";

export function InboxScreen() {
  const { workspace } = useShell();
  return (
    <Screen title="Inbox" workspace={workspace.name}>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox aria-hidden />
          </EmptyMedia>
          <EmptyTitle>You are all caught up</EmptyTitle>
          <EmptyDescription>Nothing needs your attention right now.</EmptyDescription>
        </EmptyHeader>
      </Empty>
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
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Users aria-hidden />
          </EmptyMedia>
          <EmptyTitle>Your workspace is ready</EmptyTitle>
          <EmptyDescription>
            Invite the people you work with. Up to {SEAT_LIMIT - 1} can join you.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex flex-wrap justify-center gap-2">
            <LinkButton icon={UserPlus} to={`/w/${workspace.id}/settings/members?invite=true`}>
              Invite people
            </LinkButton>
            <LinkButton icon={ArrowRight} to={`/w/${workspace.id}/inbox`} variant="outline">
              Skip for now
            </LinkButton>
          </div>
        </EmptyContent>
      </Empty>
    </Screen>
  );
}

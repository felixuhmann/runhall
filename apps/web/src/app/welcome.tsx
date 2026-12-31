import { SEAT_LIMIT, can } from "@company/shared";
import { ArrowRight, UserPlus, Users } from "lucide-react";
import { Navigate } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { useShell } from "@/hooks/use-shell";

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

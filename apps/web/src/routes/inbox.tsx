import { SEAT_LIMIT, can } from "@company/shared";
import { Check } from "lucide-react";
import { Link, Navigate } from "react-router";
import { Heading } from "@/components/heading";
import { ActionRow, Panel } from "@/components/layout";
import { buttonVariants } from "@/components/ui/button";
import { useShell } from "@/routes/shell";

export function InboxScreen() {
  const { workspace } = useShell();
  return (
    <>
      <Heading title="Inbox" workspace={workspace.name} />
      <p className="mt-3 text-muted wrap-anywhere">{workspace.name}</p>
      <Panel icon={Check} title="You are all caught up">
        Nothing needs your attention right now.
      </Panel>
    </>
  );
}

export function Welcome() {
  const { workspace } = useShell();
  if (!can(workspace, "people.manage")) {
    return <Navigate to={`/w/${workspace.id}/inbox`} replace />;
  }
  return (
    <>
      <Heading title={`Welcome to ${workspace.name}`} workspace={workspace.name} />
      <p className="mt-3 text-muted">Your workspace is ready.</p>
      <div className="mt-6 mb-10">
        <ActionRow
          title="Invite your teammates"
          text={`Up to ${SEAT_LIMIT - 1} colleagues can join you.`}
        >
          <Link
            to={`/w/${workspace.id}/teammates/invite`}
            className={buttonVariants({ variant: "link" })}
          >
            Invite
          </Link>
        </ActionRow>
      </div>
      <Link to={`/w/${workspace.id}/inbox`} className={buttonVariants()}>
        Open workspace
      </Link>
    </>
  );
}

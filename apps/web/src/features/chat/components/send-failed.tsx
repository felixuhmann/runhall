import { can } from "@company/shared";
import { Link } from "react-router";
import { ErrorText } from "@/components/common/feedback";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/call";
import { explain } from "@/lib/messages";

/** Why a message did not arrive, and what to do about it. */
export function SendFailed({ error }: { error: Error }) {
  const code = codeOf(error);
  return (
    <ErrorText>
      {code === "already_created"
        ? "An earlier try already sent something else. Sending now adds this too."
        : code === "changed_elsewhere"
          ? "Another window already picked a model for this thread. Sending now uses that one."
          : code === "skill_gone"
            ? "A skill in this message is archived or no longer available. Sending now goes without it."
            : explain(error)}
    </ErrorText>
  );
}

/** Says who can choose the first model. */
export function NoModels() {
  const { workspace } = useShell();
  return can(workspace.role, "models.manage") ? (
    <>
      There is no model yet.{" "}
      <Link to={`/w/${workspace.id}/settings/models`}>Choose one in Models</Link>
    </>
  ) : (
    `There is no model yet. ${workspace.owner.name} owns this workspace and can choose one.`
  );
}

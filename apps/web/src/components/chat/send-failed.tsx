import { can } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { offeredBy } from "@/components/chat/model-picker";
import { ErrorText } from "@/components/feedback";
import { codeOf } from "@/lib/api";
import { explain } from "@/lib/messages";
import { modelChoicesQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

/** Why a message did not arrive, and what to do about it. */
export function SendFailed({ error }: { error: Error }) {
  const { workspace } = useShell();
  const choices = useQuery({ ...modelChoicesQuery(workspace.id), enabled: false });
  const code = codeOf(error);
  if (code === "no_model" && offeredBy(choices.data).length > 0) {
    return <ErrorText>Pick a model first.</ErrorText>;
  }
  if (code === "no_model") {
    return (
      <ErrorText>
        <NoModels />
      </ErrorText>
    );
  }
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

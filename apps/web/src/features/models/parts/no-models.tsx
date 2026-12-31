import { can } from "@company/shared";
import { Link } from "react-router";
import { useShell } from "@/hooks/use-shell";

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

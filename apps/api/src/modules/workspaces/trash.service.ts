import { issueKey, uuid } from "@company/shared";
import type { TrashItem } from "@company/shared";
import type { Signer } from "../../database/actors.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { customerMove, setCustomerTrashed, trashedCustomers } from "../customers/trash.service.ts";
import { setIssueTrashed } from "../issues/issues.service.ts";
import { issueMove } from "../issues/trash.service.ts";
import { setProjectTrashed } from "../projects/projects.service.ts";
import { projectMove } from "../projects/trash.service.ts";
import type { TrashKind } from "./trash.schemas.ts";

/** What moving something with this ID, or the issue with this key, would do. Also for one in Trash. */
export async function findMove(records: WorkspaceRecords, kind: TrashKind, given: string) {
  if (kind === "issue") {
    return issueMove(records, given);
  }
  const { data: id } = uuid.safeParse(given.trim());
  if (id === undefined) {
    return null;
  }
  return kind === "project" || kind === "objective"
    ? projectMove(records, { kind, id })
    : customerMove(records, { kind, id });
}

/** Moves it to Trash or back, with all that goes along. Needs the workspace alone. */
export function setTrashed(
  records: WorkspaceRecords,
  by: Signer,
  item: TrashItem,
  isTrashed: boolean,
) {
  switch (item.kind) {
    case "issue":
      return setIssueTrashed(records, by, item.number, isTrashed);
    case "project":
    case "objective":
      return setProjectTrashed(records, by, item, isTrashed);
    default:
      return setCustomerTrashed(records, by, item, isTrashed);
  }
}

/** What of this kind is in Trash, so that an agent can name it. */
export async function namesInTrash(
  records: WorkspaceRecords,
  kind: TrashKind,
): Promise<Array<string>> {
  if (kind === "issue") {
    const prefix = await records.workspaces.prefix();
    return (await records.issues.trashed()).map(
      ({ number, title }) => `${issueKey(prefix, number)} ${title}`,
    );
  }
  const all = [...(await trashedCustomers(records)), ...(await records.projects.trashed())];
  return all.flatMap((item) => (item.kind === kind ? [`${item.name} (${item.id})`] : []));
}

import type { ProjectKind } from "@company/shared";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { TrashMove } from "../workspaces/trash.rules.ts";
import { recordsOf } from "./projects.service.ts";
import { STAYS } from "./projects.text.ts";

/** What moving a project or an objective to Trash or back would do. Null when there is none with this ID. */
export async function projectMove(
  records: WorkspaceRecords,
  { kind, id }: { kind: ProjectKind; id: string },
): Promise<TrashMove | null> {
  const row = await recordsOf(records, kind).find(id);
  return row
    ? {
        item: { kind, id, name: row.name },
        isTrashed: row.trashedAt !== null,
        along: [],
        first: null,
        stays: STAYS[kind],
      }
    : null;
}

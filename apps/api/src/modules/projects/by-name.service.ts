import { uuid } from "@company/shared";
import type { ProjectKind } from "@company/shared";
import type { WorkspaceRecords } from "../../database/records.ts";
import { recordsOf } from "./projects.service.ts";
import { noProjectCalled } from "./projects.text.ts";

/** The project or the objective with this ID, or why there is none. */
export async function projectWith(records: WorkspaceRecords, kind: ProjectKind, given: string) {
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await recordsOf(records, kind).find(id));
  return row && !row.trashedAt ? row : noProjectCalled(given, kind);
}

import { issueKey } from "@company/shared";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { TrashMove } from "../workspaces/trash.rules.ts";
import { issueNumberIn } from "./by-name.service.ts";
import { SUB_ISSUES } from "./issues.text.ts";

/** What moving the issue with this key to Trash or back would do. Null when there is none. */
export async function issueMove(
  { issues, relations, workspaces }: WorkspaceRecords,
  key: string,
): Promise<TrashMove | null> {
  const prefix = await workspaces.prefix();
  const number = issueNumberIn(key, prefix);
  const row = number === null ? undefined : await issues.find({ number });
  if (!row) {
    return null;
  }
  const hasSubIssues = (await relations.list(row.number)).some(({ side }) => side === "child");
  return {
    item: {
      kind: "issue",
      number: row.number,
      key: issueKey(prefix, row.number),
      title: row.title,
    },
    isTrashed: row.trashedAt !== null,
    along: [],
    first: null,
    stays: hasSubIssues ? SUB_ISSUES : null,
  };
}

import { can } from "@company/shared";
import type { Action, Role } from "@company/shared";
import { roleOf } from "../domain/access.ts";
import type { Database } from "../repositories/database.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { Problem } from "./problem.ts";

type WorkspaceRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["workspace"]>>>;

interface Request {
  userId: string;
  workspaceId: string;
  /** Checked against the caller's current role. Without it, membership is enough. */
  action?: Action;
  /**
   * `true` for changes to people, invitations, ownership or page access, so that two never
   * interleave. `"shared"` for writing pages, so that nobody is removed halfway through.
   */
  lock?: true | "shared";
}

export interface Entry {
  records: WorkspaceRecords;
  workspace: WorkspaceRow;
  role: Role;
}

/** The only way into a workspace for its members. `work` runs in the transaction that checked. */
export function enter<T>(
  database: Database,
  { userId, workspaceId, action, lock }: Request,
  work: (entry: Entry) => Promise<T>,
): Promise<T> {
  return database.inWorkspace({ userId, workspaceId }, async (records) => {
    if (lock) {
      await (lock === "shared" ? records.lockShared() : records.lock());
    }
    const workspace = await records.workspace();
    const membership = await records.member(userId);
    if (!workspace || !membership) {
      throw new Problem("not_found");
    }
    const role = roleOf(workspace, membership);
    if (action && !can({ role, kind: workspace.kind }, action)) {
      throw new Problem("forbidden");
    }
    return work({ records, workspace, role });
  });
}

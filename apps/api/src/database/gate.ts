import { can } from "@company/shared";
import type { Action, Role } from "@company/shared";
import { roleOf } from "../modules/workspaces/workspaces.rules.ts";
import { Problem } from "../platform/problem.ts";
import type { Reader } from "./actors.ts";
import type { Database } from "./database.ts";
import type { WorkspaceRecords } from "./records.ts";

type WorkspaceRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["workspaces"]["find"]>>>;

interface Request {
  userId: string;
  workspaceId: string;
  /** Checked against the caller's current role. Without it, membership is enough. */
  action?: Action;
  signsAs?: string;
  /**
   * `true` for changes to people, invitations, ownership or page access, so that two never
   * interleave. `"shared"` for writing pages, so that nobody is removed halfway through.
   */
  lock?: true | "shared";
  /** Several queries that have to agree with each other. Only for reading, and without a lock. */
  isSnapshot?: boolean;
}

export interface Entry {
  records: WorkspaceRecords;
  workspace: WorkspaceRow;
  role: Role;
}

/** The only way into a workspace for its members. `work` runs in the transaction that checked. */
export function enter<T>(
  database: Database,
  { userId, workspaceId, action, lock, signsAs, isSnapshot = false }: Request,
  work: (entry: Entry) => Promise<T>,
): Promise<T> {
  return database.inWorkspace(
    { userId, workspaceId, ...(signsAs && { actorId: signsAs }) },
    async (records) => {
      if (lock) {
        await (lock === "shared" ? records.lockShared() : records.lock());
      }
      const workspace = await records.workspaces.find();
      const membership = await records.members.find(userId);
      if (!workspace || !membership) {
        throw new Problem("not_found");
      }
      const role = roleOf(workspace, membership);
      if (action && !can(role, action)) {
        throw new Problem("forbidden");
      }
      return work({ records, workspace, role });
    },
    { isSnapshot },
  );
}

/**
 * The way in for work on a thread, with the access of whoever reads in it. A person has to be a
 * member still, and a public agent has to exist still. Its starter may have left since.
 */
export function enterAs<T>(
  database: Database,
  workspaceId: string,
  reader: Reader,
  work: (entry: Pick<Entry, "records" | "workspace">) => Promise<T>,
  lock: true | "shared" = "shared",
): Promise<T> {
  if ("userId" in reader) {
    return enter(database, { ...reader, workspaceId, lock }, work);
  }
  return database.inWorkspace({ ...reader, workspaceId }, async (records) => {
    await (lock === "shared" ? records.lockShared() : records.lock());
    const workspace = await records.workspaces.find();
    if (!workspace || !(await records.agents.exists(reader.agentId))) {
      throw new Problem("not_found");
    }
    return work({ records, workspace });
  });
}

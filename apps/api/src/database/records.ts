import { enterScope } from "@company/db";
import type { Prisma, Scope, Transaction } from "@company/db";
import { agentRecords } from "../modules/agents/agents.repository.ts";
import { noteRecords } from "../modules/agents/notes.repository.ts";
import { computerRecords } from "../modules/computers/computers.repository.ts";
import { connectionRecords } from "../modules/connections/connections.repository.ts";
import { companyRecords } from "../modules/customers/companies.repository.ts";
import { contactRecords } from "../modules/customers/contacts.repository.ts";
import { salesMergeRecords } from "../modules/customers/merge.repository.ts";
import { salesSearchRecords } from "../modules/customers/search.repository.ts";
import { dealRecords } from "../modules/deals/deals.repository.ts";
import { stageRecords } from "../modules/deals/stages.repository.ts";
import { deviceRecords } from "../modules/devices/devices.repository.ts";
import { planUsageRecords } from "../modules/devices/plan-usage.repository.ts";
import { turnRecords } from "../modules/devices/turns.repository.ts";
import { fileRecords } from "../modules/files/files.repository.ts";
import { inboxRecords } from "../modules/inbox/inbox.repository.ts";
import { commentRecords } from "../modules/issues/comments.repository.ts";
import { issueRecords } from "../modules/issues/issues.repository.ts";
import { labelRecords } from "../modules/issues/labels.repository.ts";
import { recordingRecords } from "../modules/learning/recordings.repository.ts";
import { modelRecords } from "../modules/models/models.repository.ts";
import { usageRecords } from "../modules/models/usage.repository.ts";
import { pageRecords } from "../modules/pages/pages.repository.ts";
import { projectRecords } from "../modules/projects/projects.repository.ts";
import { routineRecords } from "../modules/routines/routines.repository.ts";
import { requestRecords } from "../modules/runs/requests.repository.ts";
import { runRecords } from "../modules/runs/runs.repository.ts";
import { taskRecords } from "../modules/runs/tasks.repository.ts";
import { salesActivityRecords } from "../modules/sales-activity/sales-activity.repository.ts";
import { salesFieldRecords } from "../modules/sales-fields/sales-fields.repository.ts";
import { salesImportRecords } from "../modules/sales-import/sales-import.repository.ts";
import { pluginRecords } from "../modules/skills/plugins.repository.ts";
import { skillRecords } from "../modules/skills/skills.repository.ts";
import { routineReader, threadReader } from "../modules/threads/readers.repository.ts";
import { searchRecords } from "../modules/threads/search.repository.ts";
import { threadRecords } from "../modules/threads/threads.repository.ts";
import { toolRuleRecords } from "../modules/tools/tools.repository.ts";
import { viewRecords } from "../modules/views/views.repository.ts";
import { readRoleRecords } from "../modules/workspaces/read-roles.repository.ts";
import type { WorkspaceEvent } from "../modules/workspaces/workspaces.schemas.ts";
import type { Queue } from "../platform/queue.ts";
import { actorFields } from "./actors.ts";
import type { Reader } from "./actors.ts";

export type WorkspaceRecords = ReturnType<typeof workspaceRecords>;

const memberFields = {
  userId: true,
  role: true,
  joinedAt: true,
  user: { select: { name: true, email: true } },
} satisfies Prisma.MembershipSelect;

const invitationFields = {
  id: true,
  email: true,
  role: true,
  expiresAt: true,
} satisfies Prisma.InvitationSelect;

/**
 * One workspace's rows inside one transaction. Row-level security also shows a person their
 * memberships elsewhere, so every query here names the workspace.
 */
export function workspaceRecords(
  tx: Transaction,
  scope: Scope & { workspaceId: string },
  queue: Queue,
) {
  const { workspaceId } = scope;
  let current = scope;
  // A thread reader can briefly need the owner's scope to check the model before Continue.
  const as = async <T>(next: typeof scope, work: () => Promise<T>): Promise<T> => {
    const previous = current;
    await enterScope(tx, next);
    current = next;
    let result: T;
    try {
      result = await work();
    } catch (error) {
      current = previous;
      // After an error of the database this fails too, and must not hide that one.
      await enterScope(tx, previous).catch(() => undefined);
      throw error;
    }
    current = previous;
    await enterScope(tx, previous);
    return result;
  };
  const asReader = <T>(reader: Reader, work: () => Promise<T>) =>
    as(
      "userId" in reader
        ? { workspaceId, userId: reader.userId, actorId: reader.signsAs ?? reader.userId }
        : { workspaceId, ...reader },
      work,
    );
  const asThreadReader = async <T>(
    conversationId: string,
    work: () => Promise<T>,
  ): Promise<T | null> => {
    const reader = await threadReader(tx, conversationId);
    return reader && asReader(reader, work);
  };
  const connections = connectionRecords(tx, workspaceId);
  const skills = skillRecords(tx, workspaceId);
  return {
    pages: pageRecords(tx, workspaceId),
    issues: issueRecords(tx, workspaceId),
    labels: labelRecords(tx, workspaceId),
    views: viewRecords(tx, workspaceId),
    projects: projectRecords(tx, workspaceId, "project"),
    objectives: projectRecords(tx, workspaceId, "objective"),
    companies: companyRecords(tx, workspaceId),
    contacts: contactRecords(tx, workspaceId),
    deals: dealRecords(tx, workspaceId),
    stages: stageRecords(tx, workspaceId),
    fields: salesFieldRecords(tx, workspaceId),
    salesActivity: salesActivityRecords(tx, workspaceId),
    imports: salesImportRecords(tx, workspaceId),
    merges: salesMergeRecords(tx, workspaceId),
    salesSearch: salesSearchRecords(tx, workspaceId),
    comments: commentRecords(tx, workspaceId),
    readRoles: readRoleRecords(tx, workspaceId),
    connections,
    models: modelRecords(tx, workspaceId),
    usage: usageRecords(tx, workspaceId),
    runs: runRecords(tx, workspaceId, queue, skills, asThreadReader),
    tasks: taskRecords(tx, workspaceId, queue),
    search: searchRecords(tx, workspaceId),
    requests: requestRecords(tx, workspaceId),
    toolRules: toolRuleRecords(tx, workspaceId),
    /**
     * Stop and Continue follow task edges, and a decision a card that the acting person sees. Each
     * thread may have a different reader. Null when the thread is gone.
     */
    asThreadReader,

    /** The same for a routine, because one event can start several. Null when the routine is gone. */
    asRoutineReader: async <T>(
      routineId: string,
      work: (reader: Reader) => Promise<T>,
    ): Promise<T | null> => {
      const reader = await routineReader(tx, routineId);
      return reader && asReader(reader, () => work(reader));
    },

    /** When `work` fails, only what it did is taken back, and the transaction can go on. */
    apart: async <T>(work: () => Promise<T>): Promise<{ done: T } | { error: unknown }> => {
      await tx.$executeRaw`SAVEPOINT apart`;
      try {
        const done = await work();
        await tx.$executeRaw`RELEASE SAVEPOINT apart`;
        return { done };
      } catch (error) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT apart`;
        return { error };
      }
    },
    threads: threadRecords(tx, workspaceId),
    routines: routineRecords(tx, workspaceId),
    inbox: inboxRecords(tx, workspaceId),
    agents: agentRecords(tx, workspaceId),
    notes: noteRecords(tx, workspaceId),
    skills,
    plugins: pluginRecords(tx, workspaceId),
    computers: computerRecords(tx, workspaceId, queue),
    files: fileRecords(tx, workspaceId),
    recordings: recordingRecords(tx, workspaceId, queue),
    devices: deviceRecords(tx, workspaceId),
    turns: turnRecords(tx, workspaceId),
    planUsage: planUsageRecords(tx, workspaceId),

    /**
     * Check access, read the owner's model settings, end work a person can no longer do, or let an
     * agent change itself for a person who may. It signs that with `actorId`.
     */
    actingAs: <T>(
      who: string | { agentId: string } | { userId: string; actorId: string },
      work: () => Promise<T>,
    ) =>
      as(
        typeof who === "string"
          ? { userId: who, workspaceId }
          : "userId" in who
            ? { workspaceId, ...who }
            : { workspaceId, agentId: who.agentId, privateTo: null },
        work,
      ),

    /** Runs `work` with the same access, and signs what it adds as an agent that works for a person. */
    signingAs: <T>(agentId: string, work: () => Promise<T>) =>
      current.userId === undefined ? work() : as({ ...current, actorId: agentId }, work),

    // Queue before taking the row lock. Otherwise new readers can pass a waiting Stop forever.
    // Keep the row lock for writers and foreign keys that meet us on the workspace itself.
    lock: async () => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}::uuid::text, 0))`;
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
    },

    lockShared: async () => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${workspaceId}::uuid::text, 0))`;
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR SHARE`;
    },

    workspace: () =>
      tx.workspace.findUnique({
        where: { id: workspaceId },
        select: {
          id: true,
          name: true,
          timeZone: true,
          issuePrefix: true,
          currency: true,
          ownerId: true,
          owner: { select: { user: { select: { name: true } } } },
        },
      }),

    lastEdit: () =>
      tx.workspaceEvent.findFirst({
        where: { workspaceId, kind: "workspace.edited" satisfies WorkspaceEvent["kind"] },
        select: { createdAt: true, actor: { select: actorFields } },
        orderBy: { createdAt: "desc" },
      }),

    /** Returns false when the ID is taken. */
    create: async (
      ownerId: string,
      workspace: Pick<Prisma.WorkspaceCreateManyInput, "name" | "timeZone" | "issuePrefix">,
    ) => {
      const { count } = await tx.workspace.createMany({
        data: { id: workspaceId, ownerId, ...workspace },
        skipDuplicates: true,
      });
      return count === 1;
    },

    edit: (values: {
      name?: string;
      timeZone?: string;
      issuePrefix?: string;
      currency?: string;
      ownerId?: string;
    }) => tx.workspace.updateMany({ where: { id: workspaceId }, data: values }),

    /** Takes everything in the workspace with it. */
    remove: () => tx.workspace.deleteMany({ where: { id: workspaceId } }),

    members: () =>
      tx.membership.findMany({
        where: { workspaceId },
        select: memberFields,
        orderBy: { joinedAt: "asc" },
      }),

    member: (userId: string) =>
      tx.membership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
        select: memberFields,
      }),

    /** Someone who returns still has the row that names them. */
    addMember: async (userId: string, role: Prisma.MembershipCreateManyInput["role"]) => {
      await tx.actor.createMany({
        data: { workspaceId, id: userId, kind: "person", userId },
        skipDuplicates: true,
      });
      return tx.membership.create({ data: { workspaceId, userId, role }, select: memberFields });
    },

    setRole: (userId: string, role: Prisma.MembershipCreateManyInput["role"]) =>
      tx.membership.update({
        where: { workspaceId_userId: { workspaceId, userId } },
        data: { role },
        select: memberFields,
      }),

    removeMember: (userId: string) => tx.membership.deleteMany({ where: { workspaceId, userId } }),

    invitations: () =>
      tx.invitation.findMany({
        where: { workspaceId },
        select: invitationFields,
        orderBy: { createdAt: "asc" },
      }),

    invitationsFrom: (invitedBy: string) =>
      tx.invitation.findMany({ where: { workspaceId, invitedBy }, select: invitationFields }),

    invitation: (key: { id: string } | { tokenHash: string }) =>
      tx.invitation.findFirst({ where: { workspaceId, ...key }, select: invitationFields }),

    saveInvitation: (
      invitation: Pick<
        Prisma.InvitationCreateManyInput,
        "email" | "role" | "tokenHash" | "expiresAt" | "invitedBy"
      >,
    ) => {
      const { email, ...rotated } = invitation;
      return tx.invitation.upsert({
        where: { workspaceId_email: { workspaceId, email } },
        create: { workspaceId, ...invitation },
        update: rotated,
        select: invitationFields,
      });
    },

    removeInvitation: (id: string) => tx.invitation.deleteMany({ where: { workspaceId, id } }),

    /** Stamped here because the transaction may have started long before it got the lock. */
    record: (actorId: string, event: WorkspaceEvent) =>
      tx.workspaceEvent.create({
        data: { workspaceId, actorId, createdAt: new Date(), ...event },
        select: { id: true },
      }),
  };
}

import { enterScope } from "@company/db";
import type { Prisma, Scope, Transaction } from "@company/db";
import type { WorkspaceEvent } from "../domain/events.ts";
import { actorFields } from "./actor-records.ts";
import { agentRecords } from "./agent-records.ts";
import { commentRecords } from "./comment-records.ts";
import { inboxRecords } from "./inbox-records.ts";
import { companyRecords } from "./company-records.ts";
import { connectionRecords } from "./connection-records.ts";
import { computerRecords } from "./computer-records.ts";
import { contactRecords } from "./contact-records.ts";
import { dealRecords } from "./deal-records.ts";
import { deviceRecords } from "./device-records.ts";
import { fileRecords } from "./file-records.ts";
import { issueRecords } from "./issue-records.ts";
import { labelRecords } from "./label-records.ts";
import { modelRecords } from "./model-records.ts";
import { noteRecords } from "./note-records.ts";
import { pageRecords } from "./page-records.ts";
import { planUsageRecords } from "./plan-usage-records.ts";
import { pluginRecords } from "./plugin-records.ts";
import { projectRecords } from "./project-records.ts";
import type { Queue } from "./queue.ts";
import { readRoleRecords } from "./read-role-records.ts";
import { recordingRecords } from "./recording-records.ts";
import { requestRecords } from "./request-records.ts";
import { salesActivityRecords } from "./sales-activity-records.ts";
import { salesSearchRecords } from "./sales-search-records.ts";
import { searchRecords } from "./search-records.ts";
import { salesFieldRecords } from "./sales-field-records.ts";
import { salesImportRecords } from "./sales-import-records.ts";
import { salesMergeRecords } from "./sales-merge-records.ts";
import { stageRecords } from "./stage-records.ts";
import { taskRecords } from "./task-records.ts";
import { threadReader } from "./thread-reader.ts";
import { toolRuleRecords } from "./tool-rule-records.ts";
import { routineRecords } from "./routine-records.ts";
import { runRecords } from "./run-records.ts";
import { threadRecords } from "./thread-records.ts";
import { skillRecords } from "./skill-records.ts";
import { turnRecords } from "./turn-records.ts";
import { usageRecords } from "./usage-records.ts";
import { viewRecords } from "./view-records.ts";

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
    try {
      return await work();
    } finally {
      current = previous;
      await enterScope(tx, previous);
    }
  };
  const asThreadReader = async <T>(
    conversationId: string,
    work: () => Promise<T>,
  ): Promise<T | null> => {
    const reader = await threadReader(tx, conversationId);
    if (!reader) {
      return null;
    }
    return as(
      "userId" in reader
        ? { workspaceId, userId: reader.userId, actorId: reader.signsAs ?? reader.userId }
        : { workspaceId, ...reader },
      work,
    );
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

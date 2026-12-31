import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { PauseReason } from "@company/shared";
import type { HandBack, Queue } from "../../platform/queue.ts";

type Task = Prisma.TaskModel;

export function taskRecords(tx: Transaction, workspaceId: string, queue: Queue) {
  const from = (callerConversationId: string, filter: Prisma.TaskWhereInput) =>
    tx.task.findMany({
      where: { workspaceId, callerConversationId, ...filter },
      orderBy: [{ step: "asc" }, { createdAt: "asc" }],
    });

  const notify = (conversationId: string) =>
    queue.addThreadJob(tx, { kind: "deliver", workspaceId, conversationId });

  return {
    /** Both the edge and the thread are new, and are committed with the caller's receipt. */
    create: async (
      task: Omit<Prisma.TaskCreateManyInput, "workspaceId">,
      thread: Omit<Prisma.ConversationCreateManyInput, "workspaceId">,
    ) => {
      await tx.conversation.createMany({ data: { workspaceId, ...thread } });
      await tx.task.createMany({ data: { workspaceId, ...task } });
    },

    of: (conversationId: string) =>
      tx.task.findUnique({
        where: { workspaceId_conversationId: { workspaceId, conversationId } },
      }),

    find: (id: string) => tx.task.findUnique({ where: { workspaceId_id: { workspaceId, id } } }),

    from: (callerConversationId: string) => from(callerConversationId, {}),
    open: (callerConversationId: string) => from(callerConversationId, { reportedAt: null }),

    visible: (callerConversationId: string) =>
      tx.task.findMany({
        where: { workspaceId, callerConversationId },
        orderBy: [{ step: "asc" }, { createdAt: "asc" }],
        include: {
          waitingOn: { select: { id: true, name: true, face: true } },
          agent: { select: { name: true, face: true } },
          thread: {
            select: {
              id: true,
              device: { select: { name: true } },
              runs: {
                take: 1,
                orderBy: { createdAt: "desc" },
                select: { status: true, draft: true, jobId: true },
              },
            },
          },
        },
      }),

    /** A result is fixed before a later conversation in the task thread can add to it. */
    lastReply: async (runId: string) =>
      (
        await tx.event.findFirst({
          where: { workspaceId, runId, kind: { in: ["step", "stopped"] } },
          orderBy: { position: "desc" },
          select: { position: true },
        })
      )?.position ?? null,

    update: (
      id: string,
      {
        waitingFor,
        ...data
      }: Pick<Task, "state" | "waitingAgentId" | "handOffs" | "endedAt" | "resultPosition"> & {
        waitingFor: PauseReason | "request" | null;
      },
    ) =>
      tx.task.updateMany({
        where: { workspaceId, id, endedAt: null },
        data: { ...data, waitingFor: waitingFor ?? Prisma.DbNull },
      }),

    report: (ids: Array<string>) =>
      tx.task.updateMany({
        where: { workspaceId, id: { in: ids }, reportedAt: null },
        data: { reportedAt: new Date() },
      }),

    stop: (callerConversationId: string) =>
      tx.task.updateManyAndReturn({
        where: { workspaceId, callerConversationId, reportedAt: null, endedAt: null },
        data: {
          state: "stopped",
          waitingFor: Prisma.DbNull,
          waitingAgentId: null,
          endedAt: new Date(),
          reportedAt: new Date(),
        },
        select: { conversationId: true },
      }),

    checkLater: (job: HandBack, when: Date) => queue.addThreadJob(tx, job, when),
    removeCheck: (id: string) => queue.removeHandBack(tx, id),

    notify,

    /** Results of tasks wait while a call of the last step has none. */
    notifyOfResults: async (conversationId: string) => {
      const results = await from(conversationId, { reportedAt: null, state: { not: "working" } });
      if (results.length > 0) {
        await notify(conversationId);
      }
    },

    openThreadsOf: (id: string) =>
      tx.$queryRaw<Array<{ id: string }>>`SELECT task_threads_of(${id}::uuid) AS id`,
  };
}

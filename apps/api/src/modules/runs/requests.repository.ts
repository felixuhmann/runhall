import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { MAC } from "@company/shared";
import { actorFields } from "../../database/actors.ts";
import { storable } from "../../platform/stored-json.ts";
import { macAsk } from "../devices/calls.schemas.ts";
import { UNKNOWN } from "./requests.text.ts";

const shown = {
  id: true,
  kind: true,
  conversationId: true,
  step: true,
  call: true,
  toolCallId: true,
  tool: true,
  /** Only those that whoever acts can see. */
  threads: { select: { conversationId: true, step: true } },
  agentId: true,
  agent: { select: { name: true, face: true } },
  title: true,
  asked: { select: actorFields },
  createdAt: true,
  state: true,
  decidedBy: true,
  decider: { select: actorFields },
  decidedAt: true,
  answers: true,
  allowance: true,
  reason: true,
  result: true,
  isDone: true,
} satisfies Prisma.RequestSelect;

type Decision =
  | { state: "answered"; answers: Array<string> }
  | { state: "allowed"; allowance: "once" | "thread" | "routine" | "always" }
  | { state: "declined"; reason: string | null };

/** Whether an allowed call still has to run. */
const isDue = {
  state: "allowed",
  result: { equals: Prisma.DbNull },
} satisfies Prisma.RequestWhereInput;

/**
 * Cards of the threads that whoever acts can see, and of the tasks below them. Everything that
 * changes one needs the lock on the run of its own thread.
 */
export function requestRecords(tx: Transaction, workspaceId: string) {
  /** Returns false when someone changed it before. */
  const change = async (
    where: Prisma.RequestWhereInput,
    data: Prisma.RequestUncheckedUpdateManyInput,
  ) => (await tx.request.updateMany({ where: { workspaceId, ...where }, data })).count === 1;

  /** Nobody decides about these any more. */
  const end = (where: Prisma.RequestWhereInput, state: "closed" | "expired") =>
    tx.request.updateManyAndReturn({
      where: { workspaceId, state: "open", ...where },
      data: { state, decidedAt: new Date() },
      select: { id: true, step: true, call: true, tool: true },
    });

  return {
    open: async (request: Omit<Prisma.RequestCreateManyInput, "workspaceId">) => {
      await tx.request.createMany({ data: { workspaceId, ...request } });
    },

    /** The threads that this one works for, nearest first. */
    above: async (conversationId: string) => {
      const rows = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM threads_above(${conversationId}::uuid)`;
      return rows.map(({ id }) => id);
    },

    /** The card of this very call while it waits, or when it is one of `decided`. */
    same: async (
      conversationId: string,
      { tool, input }: { tool: string; input: Prisma.InputJsonValue },
      decidedIds: Array<string>,
    ) => {
      const found = await tx.request.findMany({
        where: {
          workspaceId,
          conversationId,
          tool,
          input: { equals: input },
          OR: [{ state: "open" }, isDue, { id: { in: decidedIds } }],
        },
        select: { id: true, step: true, call: true, state: true, result: true },
      });
      const cards = found.map(({ id, step, call, state, result }) => ({
        requestId: id,
        step,
        call,
        isWaiting: state === "open" || (state === "allowed" && result === null),
      }));
      return cards.find(({ isWaiting }) => isWaiting) ?? cards[0];
    },

    /**
     * The cards for calls on the computer of the person that are open, allowed and without a result, or
     * among `decided`.
     */
    onMac: async (conversationId: string, decidedIds: Array<string> = []) => {
      const rows = await tx.request.findMany({
        where: {
          workspaceId,
          conversationId,
          tool: MAC,
          OR: [{ state: "open" }, isDue, { id: { in: decidedIds } }],
        },
        select: {
          id: true,
          step: true,
          call: true,
          toolCallId: true,
          state: true,
          input: true,
          decidedBy: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return rows.map((row) => ({ ...row, input: macAsk.parse(row.input) }));
    },

    /** Not those on the computer of the person, which only the model can make again. */
    due: (conversationId: string) =>
      tx.request.findMany({
        where: { workspaceId, conversationId, ...isDue, tool: { not: MAC } },
        select: {
          id: true,
          step: true,
          call: true,
          toolCallId: true,
          run: { select: { connected: true, agentVersion: true } },
          tool: true,
          input: true,
          title: true,
          content: true,
          plan: true,
          decidedBy: true,
        },
        orderBy: [{ step: "asc" }, { createdAt: "asc" }],
      }),

    /** A card from a task may be visible here but ask about a different computer. */
    takeoverTasks: (conversationId: string, agentId: string) =>
      tx.request.findMany({
        where: {
          workspaceId,
          agentId,
          threads: { some: { conversationId } },
          conversationId: { not: conversationId },
          state: "open",
          kind: "takeover",
        },
        distinct: ["conversationId"],
        select: { conversationId: true },
        orderBy: { conversationId: "asc" },
      }),

    takeovers: (conversationId: string) =>
      tx.request.findMany({
        where: {
          workspaceId,
          conversationId,
          state: "open",
          kind: "takeover",
        },
        select: { id: true, step: true, call: true, tool: true, runId: true },
        orderBy: { step: "desc" },
      }),

    isOpen: async (conversationId: string) =>
      (await tx.request.count({ where: { workspaceId, conversationId, state: "open" } })) > 0,

    /** The titles of the open cards that show in this thread, also those of tasks below it. */
    openIn: async (conversationId: string) => {
      const rows = await tx.request.findMany({
        where: { workspaceId, state: "open", threads: { some: { conversationId } } },
        select: { title: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return rows.map(({ title }) => title);
    },

    /** The open questions that the agent of this thread asked. */
    questions: (conversationId: string) =>
      tx.request.findMany({
        where: {
          workspaceId,
          conversationId,
          state: "open",
          kind: "question",
        },
        select: { id: true, input: true, content: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),

    shown: (conversationId: string) =>
      tx.request.findMany({
        where: { workspaceId, threads: { some: { conversationId } } },
        select: shown,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),

    /** Oldest first. */
    list: (ids: Array<string>) =>
      tx.request.findMany({
        where: { workspaceId, id: { in: ids } },
        select: shown,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),

    find: (id: string) =>
      tx.request.findUnique({
        where: { workspaceId_id: { workspaceId, id } },
        select: { ...shown, runId: true, input: true, content: true },
      }),

    /** Whom the work is for. Needs the access of whoever reads in the thread. */
    forId: async (id: string) => {
      const { run } = await tx.request.findUniqueOrThrow({
        where: { workspaceId_id: { workspaceId, id } },
        select: { run: { select: { forId: true } } },
      });
      return run.forId;
    },

    /**
     * Of the agents that asked, which the acting person can use, and which are public. `isOnlyMe` is
     * whether only one person can open the thread where it asked.
     */
    access: async (ids: Array<string>) => {
      const rows = await tx.$queryRaw<
        Array<{ id: string; canUse: boolean; isPublic: boolean; isOnlyMe: boolean }>
      >`
        SELECT r.id, r.agent_id IN (SELECT usable_agents()) AS "canUse",
          t."agentKind" = 'public' AS "isPublic", t."privateTo" IS NOT NULL AS "isOnlyMe"
        FROM "request" r CROSS JOIN LATERAL thread_reader(r.conversation_id) t
        WHERE r.workspace_id = ${workspaceId}::uuid AND r.id = ANY(${ids}::uuid[])`;
      return new Map(rows.map((row) => [row.id, row]));
    },

    decide: (id: string, decidedBy: string, decision: Decision) =>
      change({ id, state: "open" }, { ...decision, decidedBy, decidedAt: new Date() }),

    finish: (id: string, result: Prisma.InputJsonValue, isDone: boolean, afterStop = false) =>
      change(
        { id, ...isDue, ...(afterStop && { result: { equals: UNKNOWN } }) },
        { ...storable({ result }), isDone },
      ),

    /** Those of a kind, or all. `mac` are the calls on the computer of the person. */
    close: (conversationId: string, which: "all" | "questions" | "mac" = "all") =>
      end(
        {
          conversationId,
          ...(which === "questions" && { kind: { not: "approval" } }),
          ...(which === "mac" && { tool: MAC }),
        },
        "closed",
      ),

    /** All of them, because the work of a routine goes on without this thread. */
    expire: (conversationId: string) => end({ conversationId }, "expired"),

    /**
     * Someone allowed a call that has not run. It must not wait for the next message. One on the
     * computer of the person runs only when the model makes it again.
     */
    isCallDue: async (conversationId: string) =>
      (await tx.request.count({
        where: {
          workspaceId,
          conversationId,
          state: "allowed",
          result: { equals: Prisma.DbNull },
          tool: { not: MAC },
        },
      })) > 0,
  };
}

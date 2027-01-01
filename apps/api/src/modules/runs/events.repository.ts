import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { ThreadFile } from "@company/shared";
import { storable, storableText } from "../../platform/stored-json.ts";
import { isLeftOut, withoutNote } from "../agents/notes.rules.ts";
import { wordsIn } from "../search/search.rules.ts";
import { threadRecords } from "../threads/threads.repository.ts";
import { openCalls } from "./history.rules.ts";
import { isWaiting } from "./runs.rules.ts";
import { readEvent } from "./runs.schemas.ts";
import type { RunEvent } from "./runs.schemas.ts";

export interface RunKey {
  conversationId: string;
  runId: string;
}

/** What someone says, under the ID their browser gave it. */
export interface Said {
  delegateTo: string | null;
  id: string;
  text: string;
  /** Started with `/`. */
  skillIds: Array<string>;
  by: string;
  /** The person an agent works for that says it. Null when a person does. */
  for: string | null;
  /** The routine that caused what an agent says. */
  routineId: string | null;
  files: Array<ThreadFile>;
}

/** Words for the teammates in `to`. Those of an agent name nobody. */
export interface Note extends Omit<Said, "routineId" | "delegateTo" | "skillIds"> {
  to: Array<string>;
}

const eventFields = {
  position: true,
  runId: true,
  kind: true,
  content: true,
  createdAt: true,
  run: { select: { forId: true } },
} satisfies Prisma.EventSelect;

/** Null and everyone but the person whose words began a run read it without the note about them. */
const readable = (
  { run: { forId }, ...stored }: Prisma.EventGetPayload<{ select: typeof eventFields }>,
  personId: string | null,
) => {
  const event = readEvent(stored);
  return {
    position: stored.position,
    runId: stored.runId,
    at: stored.createdAt,
    forId,
    event: forId === personId ? event : withoutNote(event),
  };
};

/** What people add to a thread, which wakes it for everyone. An agent can write the same. */
const WAKING = new Set<RunEvent["kind"]>(["question", "message", "note", "continued", "company"]);

/**
 * What happened in the threads that whoever acts can see, inside one transaction. Row-level security
 * leaves out all others.
 */
export function eventRecords(tx: Transaction, workspaceId: string) {
  const threads = threadRecords(tx, workspaceId);

  const insert = ({ conversationId, runId }: RunKey, from: number, events: Array<RunEvent>) =>
    tx.event.createMany({
      data: events.map((event, index) => ({
        workspaceId,
        conversationId,
        runId,
        position: from + index,
        kind: event.kind,
        content: storable(event.content),
        words: storableText(wordsIn(event)),
      })),
    });

  /** Needs the lock on the run that changing it gives, so that two events never get the same position. */
  const append = async ({ conversationId, runId }: RunKey, event: RunEvent) => {
    const { _max: last } = await tx.event.aggregate({
      where: { workspaceId, conversationId },
      _max: { position: true },
    });
    await insert({ conversationId, runId }, (last.position ?? 0) + 1, [event]);
    // Ends a look back that has begun, also when its worker is gone.
    await tx.run.updateMany({
      where: { workspaceId, conversationId, lookBack: { gt: 0 } },
      data: { lookBack: null },
    });
    if (WAKING.has(event.kind)) {
      const isFromAgent = "for" in event.content && event.content.for !== null;
      await (isFromAgent ? threads.stir(conversationId) : threads.wake(conversationId));
    }
  };

  /** The last step of a run, and the results of its calls so far. */
  const stepOf = async (runId: string) => {
    const row = await tx.event.findFirst({
      where: { workspaceId, runId, kind: "step" },
      orderBy: { position: "desc" },
    });
    const event = row && readEvent(row);
    return row && event?.kind === "step" ? { position: row.position, step: event.content } : null;
  };

  const resultsAfter = async (runId: string, position: number) => {
    const saved = await tx.event.findMany({
      where: { workspaceId, runId, kind: "result", position: { gt: position } },
    });
    return saved.flatMap((it) => {
      const result = readEvent(it);
      return result.kind === "result" ? [result.content] : [];
    });
  };

  const hasAfter = async (kinds: Array<string>, { conversationId }: RunKey, position: number) =>
    (await tx.event.count({
      where: { workspaceId, conversationId, kind: { in: kinds }, position: { gt: position } },
    })) > 0;

  return {
    insert,
    append,
    hasAfter,

    isUndone: async (conversationId: string, lesson: number) =>
      (await tx.event.count({
        where: {
          workspaceId,
          conversationId,
          kind: "undone",
          content: { path: ["lesson"], equals: lesson },
        },
      })) > 0,

    lastStep: async (runId: string) => {
      const last = await stepOf(runId);
      return last && { ...last, results: await resultsAfter(runId, last.position) };
    },

    /** A later step never starts until all calls of the previous one have a result. */
    pending: async (runId: string) => {
      const last = await stepOf(runId);
      const calls = last ? openCalls(last.step.messages) : [];
      if (!last || calls.length === 0) {
        return [];
      }
      const results = await resultsAfter(runId, last.position);
      const done = new Set(results.map(({ toolCallId }) => toolCallId));
      return calls
        .filter((it) => !done.has(it.toolCallId))
        .map((it) => ({ ...it, step: last.position, seen: last.step.seen }));
    },

    /** Under hold: a waiting result belongs to the original call, made to its approval. */
    callState: async (
      conversationId: string,
      { step, toolCallId }: { step: number; toolCallId: string },
      approved: boolean,
    ) => {
      const row = await tx.event.findFirst({
        where: {
          workspaceId,
          conversationId,
          position: { gt: step },
          kind: { in: ["sent", approved ? "made" : "result"] },
          AND: [
            { content: { path: ["step"], equals: step } },
            { content: { path: ["toolCallId"], equals: toolCallId } },
          ],
        },
        orderBy: { position: "desc" },
        select: { kind: true },
      });
      if (!row) {
        return "open";
      }
      return row.kind === "sent" ? "sent" : "done";
    },

    /** Under hold: what was written down before this call was sent. */
    sent: async (
      conversationId: string,
      { step, toolCallId }: { step: number; toolCallId: string },
    ) => {
      const row = await tx.event.findFirst({
        where: {
          workspaceId,
          conversationId,
          kind: "sent",
          AND: [
            { content: { path: ["step"], equals: step } },
            { content: { path: ["toolCallId"], equals: toolCallId } },
          ],
        },
        select: eventFields,
      });
      const event = row && readEvent(row);
      return row && event?.kind === "sent"
        ? { runId: row.runId, detail: event.content.detail, at: row.createdAt }
        : null;
    },

    /** A label for an approval comes from the same thread's page, never from the model. */
    browserPage: async (conversationId: string, ref: string | null) => {
      const row = await tx.event.findFirst({
        where: {
          workspaceId,
          conversationId,
          kind: { in: ["result", "made"] },
          AND: [
            { content: { path: ["output", "shown", "kind"], equals: "browser" } },
            ...(ref
              ? [{ content: { path: ["output", "text"], string_contains: "[ref=" + ref + "]" } }]
              : []),
          ],
        },
        orderBy: { position: "desc" },
        select: { kind: true, content: true },
      });
      const event = row && readEvent(row);
      return event && "output" in event.content ? event.content.output : null;
    },

    /** A call that the model made in this step, by its place among the calls. */
    callOf: async (conversationId: string, { step, call }: { step: number; call: number }) => {
      const row = await tx.event.findUnique({
        where: {
          workspaceId_conversationId_position: { workspaceId, conversationId, position: step },
        },
        select: { kind: true, content: true },
      });
      const event = row && readEvent(row);
      return event?.kind === "step"
        ? openCalls(event.content.messages).find((it) => it.call === call)
        : undefined;
    },

    /** The questions of tasks that this thread was woken for before. */
    questionsTold: async (conversationId: string) => {
      const rows = await tx.event.findMany({
        where: { workspaceId, conversationId, kind: "results" },
      });
      return new Set(
        rows
          .map(readEvent)
          .flatMap((event) =>
            event.kind === "results"
              ? event.content.waiting.flatMap((it) => it.questions.map((asked) => asked.requestId))
              : [],
          ),
      );
    },

    /** The cards that were decided or closed after this position. */
    decidedSince: async (conversationId: string, position: number) => {
      const rows = await tx.event.findMany({
        where: {
          workspaceId,
          conversationId,
          kind: { in: ["decided", "closed"] },
          position: { gt: position },
        },
      });
      return rows
        .map(readEvent)
        .flatMap(({ content }) => ("requestId" in content ? [content.requestId] : []));
    },

    /** Without what was said about a note, because others can read the answer later. */
    resultsOf: async (conversationId: string, step: number) => {
      const rows = await tx.event.findMany({
        where: {
          workspaceId,
          conversationId,
          kind: { in: ["result", "sent", "made"] },
          content: { path: ["step"], equals: step },
        },
        select: eventFields,
      });
      return rows.flatMap((row) => {
        const { event } = readable(row, null);
        return event.kind === "result" || event.kind === "sent" || event.kind === "made"
          ? [event.content]
          : [];
      });
    },

    /** Where a thread stands, without what it says. Null when it is not there for the reader. */
    latest: async (conversationId: string) => {
      const last = await tx.event.findFirst({
        where: { workspaceId, conversationId },
        orderBy: { position: "desc" },
        select: {
          position: true,
          run: { select: { id: true, status: true, reason: true, handOffs: true, jobId: true } },
        },
      });
      if (!last) {
        return null;
      }
      const { jobId, ...run } = last.run;
      return { ...last, run: { ...run, waitsForDevice: isWaiting(run, jobId) } };
    },

    /** Only a request gets what was said about a note, and names the person it works for. */
    list: async (
      conversationId: string,
      { after = 0, personId = null }: { after?: number; personId?: string | null } = {},
    ) => {
      const rows = await tx.event.findMany({
        where: { workspaceId, conversationId, position: { gt: after } },
        select: eventFields,
        orderBy: { position: "asc" },
      });
      return rows.map((row) => readable(row, personId));
    },

    find: async (conversationId: string, position: number) => {
      const stored = await tx.event.findUnique({
        where: { workspaceId_conversationId_position: { workspaceId, conversationId, position } },
        select: eventFields,
      });
      return stored ? readable(stored, null).event : undefined;
    },

    /** Whether the note was cleared since the model made this call. Needs the lock on the note. */
    isCleared: async (conversationId: string, step: number, toolCallId: string) => {
      const stored = await tx.event.findUniqueOrThrow({
        where: {
          workspaceId_conversationId_position: { workspaceId, conversationId, position: step },
        },
        select: { kind: true, content: true },
      });
      const event = readEvent(stored);
      return (
        event.kind === "step" &&
        openCalls(event.content.messages).some(
          (call) => call.toolCallId === toolCallId && isLeftOut(call.toolName, call.input),
        )
      );
    },

    /**
     * Takes every word about the notes on whoever acts out of what agents did for them, or one agent.
     * It reaches the threads that they can no longer open too. Needs the lock on the note, or the
     * workspace for itself.
     */
    clearNotes: async (agentId: string | null) => {
      const rows = await tx.$queryRaw<
        Array<{ conversationId: string; position: number; kind: string; content: unknown }>
      >`
        SELECT "conversation_id" AS "conversationId", "position", "kind", "content"
        FROM own_note_events(${agentId}::uuid)`;
      const cleared = rows.map(({ conversationId, position, ...stored }) => ({
        conversationId,
        position,
        content: withoutNote(readEvent(stored)).content,
      }));
      await tx.$executeRaw`
        SELECT clear_own_note_events(${agentId}::uuid, ${JSON.stringify(cleared)}::jsonb)`;
    },

    /**
     * Whether a person wrote in `conversationId` after what the agent had seen when it made a call in
     * this step of its own thread. It cannot read another thread, so there the time decides.
     */
    hasNewWords: async (conversationId: string, own: { conversationId: string; step: number }) => {
      const isOwn = conversationId === own.conversationId;
      const [found] = await tx.$queryRaw<[{ hasNew: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM "event" step
          JOIN "event" seen ON seen."workspace_id" = step."workspace_id"
            AND seen."conversation_id" = step."conversation_id"
            AND seen."position" = (step."content"->>'seen')::int
          JOIN "event" words ON words."workspace_id" = step."workspace_id"
            AND words."conversation_id" = ${conversationId}::uuid
            AND ${isOwn ? Prisma.sql`words."position" > seen."position"` : Prisma.sql`words."created_at" > seen."created_at"`}
          WHERE step."workspace_id" = ${workspaceId}::uuid
            AND step."conversation_id" = ${own.conversationId}::uuid AND step."position" = ${own.step}::int
            AND words."kind" IN ('question', 'message', 'note', 'continued')
            AND words."content"->>'text' IS NOT NULL AND words."content"->>'for' IS NULL
        ) AS "hasNew"`;
      return found.hasNew;
    },

    /** Whether a person wrote in the thread, answered a question or continued work there. */
    hasPerson: async (conversationId: string) => {
      const [found] = await tx.$queryRaw<[{ has: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM "event"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "conversation_id" = ${conversationId}::uuid
            AND "content"->>'for' IS NULL AND (
              ("kind" IN ('question', 'message', 'note') AND "content"->>'text' IS NOT NULL)
              OR "kind" = 'continued'
              OR ("kind" = 'decided' AND "content"->'decision'->>'kind' = 'answer')
            )
        ) AS "has"`;
      return found.has;
    },

    /** The message, Continue or follow-up that a browser gave this ID. */
    said: async (conversationId: string, id: string) => {
      const stored = await tx.event.findFirst({
        where: { workspaceId, conversationId, content: { path: ["id"], equals: id } },
        select: { runId: true, position: true, kind: true, content: true },
      });
      return stored && { ...stored, ...readEvent(stored) };
    },

    /** Whether a person continued this start of a routine, with words or without. Nobody else can. */
    isContinued: async (conversationId: string, routineRunId: string) =>
      (await tx.event.count({
        where: { workspaceId, conversationId, kind: "continued", run: { routineRunId } },
      })) > 0,

    hasContinuedAfter: (run: RunKey, position: number) => hasAfter(["continued"], run, position),

    /** Needs `hold`. The run stays as it is, whatever its state. */
    addNote: (run: RunKey, note: Note) => append(run, { kind: "note", content: note }),

    /** Whether its person went on without a device in this thread. */
    hasLeftDevice: async (conversationId: string) =>
      (await tx.event.count({ where: { workspaceId, conversationId, kind: "company" } })) > 0,
  };
}

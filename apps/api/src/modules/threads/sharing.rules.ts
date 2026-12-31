import { createHash } from "node:crypto";
import { answerIn } from "@company/shared";
import type { Run, ShareInput, SharePreview } from "@company/shared";
import { estimateTokens } from "../runs/context.rules.ts";
import type { Placed } from "../runs/context.rules.ts";
import { NOTE, toMessages } from "../runs/history.text.ts";
import type { Copied, RunEvent, Saved } from "../runs/runs.schemas.ts";
import { attachedIn, replyOf, toScreen } from "../runs/timeline.rules.ts";

type Row = Saved & { runId: string; forId: string; at: Date };
/** A message of a private thread before its links were checked. */
type Offered = Omit<SharePreview["messages"][number], "linksRemoved">;

/** The questions that a card asked, above what someone answered. */
const quoted = (question: string) => `> ${question.replaceAll("\n", "\n> ")}`;

/** What someone said in an event, for the copy of a thread. Null for everything that stays private. */
function saidIn({
  kind,
  content,
}: RunEvent): Pick<Offered, "text" | "by" | "for" | "files"> | null {
  switch (kind) {
    case "question":
    case "message":
    case "note": {
      const { text, by, files } = content;
      return { text, by, for: content.for, files };
    }
    case "continued":
      return { text: content.text ?? "", by: content.by, for: null, files: content.files };
    case "decided": {
      const { by, decision } = content;
      return decision.kind === "answer"
        ? {
            text: decision.answers
              .map(({ question, text }) => `${quoted(question)}\n\n${text}`)
              .join("\n\n"),
            by,
            for: content.for,
            files: [],
          }
        : null;
    }
    // The answers among the steps are found by `answersIn`. A copied message is in a shared thread.
    case "step":
    case "stopped":
    case "copied":
    case "result":
    case "sent":
    case "made":
    case "closed":
    case "results":
    case "task":
    case "routine":
    case "summary":
    case "learned":
    case "undone":
    case "waited":
    case "spent":
    case "company":
      return null;
  }
}

/** The last words of a run, whole or cut off by Stop. */
function endOf({ event }: Row) {
  if (event.kind === "step") {
    return replyOf(event.content.messages).text;
  }
  return event.kind === "stopped" ? event.content.text : "";
}

/** What the screen shows as the answer of each run, by its position, with what the agent attached. */
function answersIn(saved: Array<Row>, runs: Array<Pick<Run, "id" | "status" | "reason">>) {
  return new Map(
    runs.flatMap((run) => {
      const own = saved.filter(({ runId }) => runId === run.id);
      const answer = answerIn(
        own.flatMap((row) => toScreen(row) ?? []),
        run,
      );
      const end = own.find(({ position, event }) =>
        answer ? position === answer.position : event.kind === "stopped",
      );
      return end ? [[end.position, { text: endOf(end), files: attachedIn(own) }] as const] : [];
    }),
  );
}

/** The messages of a finished private thread with this agent that its person can share. */
export function offeredIn(
  saved: Array<Row>,
  runs: Array<Pick<Run, "id" | "status" | "reason">>,
  agentId: string,
): Array<Offered> {
  const answers = answersIn(saved, runs);
  return saved.flatMap(({ position, event, at }) => {
    const answer = answers.get(position);
    const said = answer ? { ...answer, by: agentId, for: null } : saidIn(event);
    return said && (said.text !== "" || said.files.length > 0)
      ? [{ position, ...said, isAnswer: answer !== undefined, at: at.toISOString() }]
      : [];
  });
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Stands for everything that a person looked at before they shared a thread. */
export const reviewOf = (
  { names, ...shown }: Omit<SharePreview, "review">,
  state: { workspace: string; run: { id: string; status: string } },
) =>
  digest([
    shown,
    Object.entries(names).toSorted(([a], [b]) => (a < b ? -1 : 1)),
    state.workspace,
    state.run.id,
    state.run.status,
  ]);

/** The same for a request to share, so that one that arrives twice is known again. */
export const requestOf = (sourceId: string, { agentId, review, leftOut, files }: ShareInput) =>
  digest([sourceId, agentId, review, leftOut.toSorted((a, b) => a - b), files.toSorted()]);

/**
 * A thread for a request to the model. Of copied messages it carries the newest up to a share of
 * the context window, because nothing before could summarize them. A summary may name a message
 * that it covers, so these stay among the events, where they add nothing.
 */
export function messagesWithin(
  saved: Array<Saved>,
  names: ReadonlyMap<string, string>,
  shared: boolean,
  {
    contextWindow,
    threadId,
    onDevice,
  }: { contextWindow: number | null; threadId: string | null; onDevice: boolean },
): Array<Placed> {
  const summary = saved.findLast(({ event }) => event.kind === "summary")?.event;
  const covered = summary?.kind === "summary" ? summary.content.upTo : 0;
  let left = Math.floor((contextWindow ?? COPY.window) * COPY.share);
  let isShortened = false;
  const sizeOf = (row: Saved) => estimateTokens(toMessages([row], names, shared));
  const kept = saved
    .toReversed()
    .flatMap((row): Array<Saved> => {
      const { position, event } = row;
      if (event.kind !== "copied") {
        return [row];
      }
      let size = sizeOf(row);
      if (size <= left) {
        left -= size;
        return [row];
      }
      isShortened = true;
      let { length } = event.content.text;
      let shorter = row;
      while (size > left && length > 0) {
        length = Math.floor((length * left) / size);
        shorter = { position, event: { kind: "copied", content: cut(event.content, length) } };
        size = sizeOf(shorter);
      }
      left = 0;
      if (position <= covered) {
        return [row];
      }
      return length > 0 ? [shorter] : [];
    })
    .toReversed();
  const messages = toMessages(kept, names, shared, onDevice);
  return isShortened
    ? [{ role: "user", content: shortened(threadId), position: 1 }, ...messages]
    : messages;
}

const cut = (copied: Copied, length: number): Copied => ({
  ...copied,
  text: `${copied.text.slice(0, length).toWellFormed()}\n[... ${copied.text.length - length} more characters]`,
});

const shortened = (threadId: string | null) =>
  `${NOTE}The history that was copied into this thread is too long to be here in full, so older messages or the end of a long one are missing. ${
    threadId ? `Read them with read_thread and threadId ${threadId}.` : "Say so when they matter."
  }`;

/**
 * The part of it that the messages of a copied thread may fill, and the tokens of the window where an
 * endpoint does not say.
 */
export const COPY = { share: 0.25, window: 64_000 };

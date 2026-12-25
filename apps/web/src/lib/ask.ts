import { isUnderWay } from "@company/shared";
import type { Conversation, ConversationEvent, Lookup, Run } from "@company/shared";
import { pauseText } from "./messages.ts";

export const askPath = (workspaceId: string) => `/w/${workspaceId}/brain/ask`;

export const conversationPath = (workspaceId: string, conversationId: string) =>
  `${askPath(workspaceId)}/${conversationId}`;

const hasEnded = ({ status }: Run) => status === "complete" || status === "stopped";

/** Events never change, so it does not matter which are older. `isKept` decides that for a run. */
function merge(
  saved: Conversation | undefined,
  update: Conversation,
  isKept: (known: Run, news: Run) => boolean,
): Conversation {
  const events = new Map(
    [...(saved?.events ?? []), ...update.events].map((event) => [event.position, event]),
  );
  const runs = new Map(
    (saved ? [...saved.earlier, saved.run] : []).map((known) => [known.id, known]),
  );
  for (const news of [...update.earlier, update.run]) {
    const known = runs.get(news.id);
    runs.set(news.id, known && isKept(known, news) ? known : news);
  }
  const earlier = [...runs.values()];
  const run = earlier.pop() ?? update.run;
  return {
    id: update.id,
    events: [...events.values()].toSorted((a, b) => a.position - b.position),
    earlier,
    run,
  };
}

/** Adds what the stream says is new. A run that has ended stays as it is. */
export const mergeConversation = (saved: Conversation | undefined, update: Conversation) =>
  merge(saved, update, hasEnded);

/** Adds a response, which can be late. While a run is under way, its stream knows better. */
export const mergeResponse = (saved: Conversation | undefined, response: Conversation) =>
  merge(
    saved,
    response,
    (known, news) => hasEnded(known) || (isUnderWay(known.status) && !hasEnded(news)),
  );

export type Turn = ReturnType<typeof turnsOf>[number];
export type Entry = Turn["entries"][number];

/** Each question with what followed it, oldest first. */
export function turnsOf({ events, earlier, run }: Conversation) {
  const starts = events.flatMap(({ kind }, index) => (kind === "question" ? [index] : []));
  return [...earlier, run].map((it, index) => {
    const own = events.slice(starts[index], starts[index + 1]);
    return { run: it, ...turnOf(own, it, events) };
  });
}

function turnOf(
  own: Array<ConversationEvent>,
  { status, reason, draft }: Run,
  all: Array<ConversationEvent>,
) {
  // The last step before the limit answers with what it has.
  const isAnswered = status === "complete" || reason === "too_many_steps";
  const answer = isAnswered ? own.findLast((event) => event.kind === "step") : undefined;
  const entries = own.flatMap((event) => {
    if (event.kind === "question" || event.kind === "stopped" || event === answer) {
      return [];
    }
    return event.kind === "summary"
      ? {
          kind: event.kind,
          text: event.text,
          count: all.filter(({ kind, position }) => kind === "step" && position <= event.upTo)
            .length,
        }
      : event;
  });
  const isDraftWork = draft !== null && draft.lookups.length > 0;
  return {
    question: own.find(({ kind }) => kind === "question")?.text ?? "",
    entries: isDraftWork ? [...entries, { ...draft, kind: "step" as const }] : entries,
    answer: answer?.text,
    partial: (isDraftWork ? null : draft?.text) ?? own.find(({ kind }) => kind === "stopped")?.text,
  };
}

function nameOf(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search":
      return `Searching for “${lookup.query}”`;
    case "read":
      return lookup.page ? `Opening “${lookup.page.title}”` : "Opening a page";
    case "step":
      return "Reading an earlier step again";
  }
}

export function pauseOf({ run, entries }: Pick<Turn, "run" | "entries">): string | null {
  if (run.reason !== "repeated_call") {
    return run.reason && pauseText[run.reason];
  }
  const last = entries.findLast((entry) => entry.kind === "step");
  return [pauseText[run.reason], ...(last?.lookups ?? []).map((it) => `${nameOf(it)}.`)].join(" ");
}

/** What happens right now, in words that change only when it does. */
export function activityOf({ status, draft }: Run): string {
  if (status === "queued") {
    return "Waiting to start";
  }
  if (draft?.doing) {
    return draft.doing === "retrying"
      ? "The model is not answering. Trying again"
      : "Summarizing earlier steps";
  }
  const current = draft?.lookups.at(-1);
  if (
    (current?.kind === "search" && current.found === null) ||
    (current?.kind === "read" && !current.isDone)
  ) {
    return nameOf(current);
  }
  return draft?.text && !current ? "Writing the answer" : "Thinking";
}

import { isUnderWay } from "@company/shared";
import type { Conversation, Lookup } from "@company/shared";
import { pauseText } from "./messages.ts";

export const askPath = (workspaceId: string) => `/w/${workspaceId}/brain/ask`;

export const conversationPath = (workspaceId: string, conversationId: string) =>
  `${askPath(workspaceId)}/${conversationId}`;

/** Adds what is new. Events never change, so it does not matter which of the two is older. */
export function mergeConversation(
  saved: Conversation | undefined,
  update: Conversation,
): Conversation {
  const events = new Map(
    [...(saved?.events ?? []), ...update.events].map((event) => [event.position, event]),
  );
  return { ...update, events: [...events.values()].toSorted((a, b) => a.position - b.position) };
}

/** Adds a response, which can be late. While a run is under way, its stream knows better. */
export function mergeResponse(
  saved: Conversation | undefined,
  response: Conversation,
): Conversation {
  const merged = mergeConversation(saved, response);
  return saved && isUnderWay(saved.run.status) ? { ...merged, run: saved.run } : merged;
}

export type Entry = ReturnType<typeof threadOf>["entries"][number];

export function threadOf({ events, run }: Conversation) {
  const steps = events.filter((event) => event.kind === "step");
  // The last step before the limit answers with what it has.
  const isAnswered = run.status === "complete" || run.reason === "too_many_steps";
  const answer = isAnswered ? steps.at(-1) : undefined;
  const entries = events.flatMap((event) => {
    if (event.kind === "question" || event.kind === "stopped" || event === answer) {
      return [];
    }
    return event.kind === "summary"
      ? {
          kind: event.kind,
          text: event.text,
          count: steps.filter(({ position }) => position <= event.upTo).length,
        }
      : event;
  });
  const { draft } = run;
  const isDraftWork = draft !== null && draft.lookups.length > 0;
  return {
    question: events.find(({ kind }) => kind === "question")?.text ?? "",
    entries: isDraftWork ? [...entries, { ...draft, kind: "step" as const }] : entries,
    answer: answer?.text,
    partial:
      (isDraftWork ? null : draft?.text) ?? events.find(({ kind }) => kind === "stopped")?.text,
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

export function pauseOf({ events, run }: Conversation): string | null {
  if (run.reason !== "repeated_call") {
    return run.reason && pauseText[run.reason];
  }
  const last = events.findLast((event) => event.kind === "step");
  return [pauseText[run.reason], ...(last?.lookups ?? []).map((it) => `${nameOf(it)}.`)].join(" ");
}

/** What happens right now, in words that change only when it does. */
export function activityOf({ status, draft }: Conversation["run"]): string {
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

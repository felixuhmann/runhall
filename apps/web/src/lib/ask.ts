import type { Conversation } from "@company/shared";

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

/** What the screen shows, from the events and the step in progress. */
export function threadOf({ events, run }: Conversation) {
  const steps = events.filter((event) => event.kind === "step");
  const answer = run.status === "complete" ? steps.pop() : undefined;
  const { draft } = run;
  const isDraftWork = draft !== null && draft.lookups.length > 0;
  return {
    question: events.find(({ kind }) => kind === "question")?.text ?? "",
    /** What the model did and noted on the way to its answer. */
    steps: isDraftWork ? [...steps, draft] : steps,
    answer: answer?.text,
    /** The part of an answer that is being written, or that was cut off. */
    partial:
      (isDraftWork ? null : draft?.text) ?? events.find(({ kind }) => kind === "stopped")?.text,
  };
}

/** What happens right now, in words that change only when it does. */
export function activityOf({ status, draft }: Conversation["run"]): string {
  if (status === "queued") {
    return "Waiting to start";
  }
  const current = draft?.lookups.at(-1);
  if (current?.kind === "search" && current.found === null) {
    return `Searching for “${current.query}”`;
  }
  if (current?.kind === "read" && !current.isDone) {
    return "Opening a page";
  }
  return draft?.text && !current ? "Writing the answer" : "Thinking";
}

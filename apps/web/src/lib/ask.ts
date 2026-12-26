import { isUnderWay } from "@company/shared";
import type { Conversation, ConversationEvent, Lookup, PauseReason, Run } from "@company/shared";
import { agentPath } from "./agents.ts";
import { pauseText } from "./messages.ts";

export const askPath = (workspaceId: string) => `/w/${workspaceId}/brain/ask`;

/** `agentId` is null for a thread with Ask. */
export const conversationPath = (
  workspaceId: string,
  agentId: string | null,
  conversationId: string,
) =>
  agentId === null
    ? `${askPath(workspaceId)}/${conversationId}`
    : `${agentPath(workspaceId, agentId)}/threads/${conversationId}`;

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
    agent: update.agent,
    model: update.model,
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
type Entry = Turn["entries"][number];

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

export type Work = Extract<Entry, { kind: "step" | "summary" }>;
export type ChatMessage =
  | { id: string; role: "user"; text: string }
  | {
      id: string;
      role: "assistant";
      /** What was done since the message above. */
      work: Array<Work>;
      text: string;
      /** Why it paused here, before the person continued. */
      continued?: PauseReason | undefined;
      /** Only the last message of a question says how that ended. */
      ending?: Turn;
    };

/** The conversation as people read it. What someone adds during the work splits it in two. */
export const messagesOf = (turns: Array<Turn>): Array<ChatMessage> =>
  turns.flatMap((turn) => {
    const { run, question, entries, answer, partial } = turn;
    const messages: Array<ChatMessage> = [
      { id: `${run.id}-question`, role: "user", text: question },
    ];
    let work: Array<Work> = [];
    for (const entry of entries) {
      if (entry.kind === "step" || entry.kind === "summary") {
        work.push(entry);
        continue;
      }
      const continued = entry.kind === "continued" ? entry.reason : undefined;
      if (work.length > 0 || continued) {
        const id = `${run.id}-${entry.position}-work`;
        messages.push({
          id,
          role: "assistant",
          work,
          text: "",
          continued,
        });
        work = [];
      }
      if (entry.text) {
        messages.push({ id: `${run.id}-${entry.position}`, role: "user", text: entry.text });
      }
    }
    messages.push({
      id: run.id,
      role: "assistant",
      work,
      text: answer ?? partial ?? "",
      ending: turn,
    });
    return messages;
  });

/** What was done, in a few words. */
export function summaryOf(work: Array<Work>): string {
  const lookups = work.flatMap((entry) => (entry.kind === "step" ? entry.lookups : []));
  const searches = lookups.filter(({ kind }) => kind === "search").length;
  const pages = new Set(
    lookups.flatMap((lookup) => (lookup.kind === "read" && lookup.page ? [lookup.page.id] : [])),
  ).size;
  const parts = [
    searches > 0 && `searched ${searches === 1 ? "once" : `${searches} times`}`,
    pages > 0 && `read ${pages === 1 ? "1 page" : `${pages} pages`}`,
  ].filter((part) => part !== false);
  const text = parts.join(" and ") || "worked on this";
  return text.charAt(0).toUpperCase() + text.slice(1);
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

function pauseOf({ run, entries }: Pick<Turn, "run" | "entries">): string | null {
  if (run.reason !== "repeated_call") {
    return run.reason && pauseText[run.reason];
  }
  const last = entries.findLast((entry) => entry.kind === "step");
  return [pauseText[run.reason], ...(last?.lookups ?? []).map((it) => `${nameOf(it)}.`)].join(" ");
}

/** How a question ended when it did not end with an answer. */
export function interruptionOf(turn: Turn): { title: string; text: string } | null {
  const { run, entries, partial } = turn;
  if (run.status !== "stopped" && !run.reason) {
    return null;
  }
  const kept = entries.length > 0 || partial ? "What it found so far stays here." : null;
  return {
    title: run.reason ? "Paused" : "Stopped",
    text: [pauseOf(turn), kept].filter(Boolean).join(" "),
  };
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

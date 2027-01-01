import { answerIn } from "@company/shared";
import type { Conversation, ConversationEvent, Run } from "@company/shared";

/** What begins a run without a question. The first two also come in the middle of one. */
const beginsRun = (event: ConversationEvent) =>
  event.kind === "results" || event.kind === "decided" || event.kind === "company";
/** What the agent learned, and who took it back. */
export type Learned = Extract<ConversationEvent, { kind: "learned" }> & { undoneBy: string | null };
/** A message of a private thread that someone shared as this one. */
export type Copied = Extract<ConversationEvent, { kind: "copied" }>;
type Said = Exclude<ConversationEvent, { kind: "learned" | "undone" }>;
const isSaid = (event: ConversationEvent): event is Said =>
  event.kind !== "learned" && event.kind !== "undone";

export type Turn = ReturnType<typeof turnsOf>[number];
export type Entry = Turn["entries"][number];

/**
 * Each question or run of a routine with what followed it, oldest first. A shared thread can open with
 * words for a teammate, which then stand where a question would.
 */
export function turnsOf({ events, earlier, run }: Conversation) {
  const runs = [...earlier, run];
  const starts: Array<number> = [];
  for (const [index, event] of events.entries()) {
    if (
      event.position === 1 ||
      event.kind === "question" ||
      event.kind === "routine" ||
      (beginsRun(event) && event.runId === runs[starts.length]?.id)
    ) {
      starts.push(index);
    }
  }
  return runs.map((it, index) => {
    const own = events.slice(starts[index], starts[index + 1]);
    /** Its person went on without the device, so the run below has its end. */
    const isLeft = events[starts[index + 1] ?? -1]?.kind === "company";
    return { run: it, isLeft, ...turnOf(own, it, events) };
  });
}

/** What the model is at now. */
function underWay(draft: Run["draft"]) {
  if (draft?.command) {
    return [{ kind: "running" as const, command: draft.command }];
  }
  return draft && draft.lookups.length > 0 ? [{ ...draft, kind: "step" as const }] : [];
}

function turnOf(happened: Array<ConversationEvent>, run: Run, all: Array<ConversationEvent>) {
  const own = happened.filter(isSaid);
  const { draft } = run;
  const answer = answerIn(own, run);
  const asked = own.find((event) => event.kind === "question" || event.kind === "task");
  const end = answer ?? own.find((event) => event.kind === "stopped");
  const isAfter = (event: Said) =>
    event.kind === "note" && end !== undefined && event.position > end.position;
  const entries = own.flatMap((event) => {
    if (
      event.kind === "question" ||
      event.kind === "task" ||
      (event.kind === "result" && !event.change) ||
      event.kind === "decided" ||
      event.kind === "copied" ||
      event.kind === "routine" ||
      event === answer ||
      isAfter(event)
    ) {
      return [];
    }
    if (event.kind === "stopped") {
      const { position, change } = event;
      return change ? { position, kind: "result" as const, change } : [];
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
    /** What came along from a private thread, before anything was said here. */
    history: own.filter((event) => event.kind === "copied"),
    /** What a run of a routine began with. */
    began: own.find((event) => event.kind === "routine"),
    /** Absent when the thread opened with words for a teammate, and nothing was asked yet. */
    question: asked?.text,
    isReport: own[0] !== undefined && (beginsRun(own[0]) || own[0].kind === "routine"),
    by: asked?.by,
    for: asked?.for,
    skills: asked?.kind === "question" ? asked.skills : undefined,
    files: asked?.files ?? [],
    /** What teammates wrote to each other once the work had ended. */
    after: own.flatMap((event) => (event.kind === "note" && isAfter(event) ? [event] : [])),
    /** Someone can take one back much later, while the thread goes on. */
    learned: happened.flatMap((event): Array<Learned> => {
      if (event.kind !== "learned") {
        return [];
      }
      const undone = all.find((it) => it.kind === "undone" && it.lesson === event.position);
      return [{ ...event, undoneBy: undone?.kind === "undone" ? undone.by : null }];
    }),
    entries: [...entries, ...underWay(draft)],
    answer: answer?.text,
    partial:
      (isDraftWork ? null : draft?.text) ?? own.find((event) => event.kind === "stopped")?.text,
  };
}

/** A skill that a message started with `/`. */
export type Started = Extract<ConversationEvent, { kind: "question" }>["skills"][number];

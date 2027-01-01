import type {
  Conversation,
  ConversationEvent,
  PauseReason,
  Run,
  ThreadFile,
} from "@company/shared";
import type { RunBegan } from "@/features/routines/model/routines";
import { formatNames } from "@/lib/format/names";
import type { Entry, Started, Copied, Turn } from "./turns.ts";

export type Work = Extract<Entry, { kind: "step" | "summary" | "result" | "running" }>;
export type ChatMessage =
  | {
      id: string;
      role: "user";
      text: string;
      /** Who wrote it. Absent while it is being sent. */
      by?: string | undefined;
      /** The person an agent works for that wrote it. */
      for?: string | null | undefined;
      files?: Array<ThreadFile> | undefined;
      skills?: Array<Started> | undefined;
      /** The teammates it is for, or nobody when an agent left it. Then it started nothing. */
      to?: Array<string> | undefined;
      /** The tasks whose results came back here, instead of words. The agent goes on with them. */
      results?: Extract<ConversationEvent, { kind: "results" }> | undefined;
      /** The model of the workspace that its person went on with, instead of words. */
      company?: string | undefined;
      /** What was shared from a private thread, instead of words. */
      history?: Array<Copied> | undefined;
      /** What a run of a routine began with, instead of words. */
      began?: RunBegan | undefined;
    }
  | {
      id: string;
      role: "assistant";
      /** What was done since the message above. */
      work: Array<Work>;
      text: string;
      /** Why it paused here, before someone continued, and who did. */
      continued?: { reason: PauseReason; by: string } | undefined;
      /** Only the last message of a question says how that ended. */
      ending?: Turn;
    };

/** The question, or the routine that asked instead. A report begins with neither. */
function beginningOf(turn: Turn): Array<ChatMessage> {
  const { run, began, question, by, files, skills } = turn;
  if (question !== undefined) {
    const id = `${run.id}-question`;
    return [{ id, role: "user", text: question, by, for: turn.for, files, skills }];
  }
  return began ? [{ id: `${run.id}-routine`, role: "user", text: "", began }] : [];
}

/** The conversation as people read it. What someone adds during the work splits it in two. */
export const messagesOf = (turns: Array<Turn>): Array<ChatMessage> =>
  turns.flatMap((turn) => {
    const { run, history, question, after, entries, answer, partial } = turn;
    if (question === undefined && !turn.isReport) {
      const notes = entries.flatMap((entry) => (entry.kind === "note" ? [said(run, entry)] : []));
      return history.length > 0
        ? [{ id: `${run.id}-history`, role: "user", text: "", history }, ...notes]
        : notes;
    }
    const messages = beginningOf(turn);
    let work: Array<Work> = [];
    for (const entry of entries) {
      if (
        entry.kind === "step" ||
        entry.kind === "summary" ||
        entry.kind === "result" ||
        entry.kind === "running"
      ) {
        work.push(entry);
        continue;
      }
      const continued =
        entry.kind === "continued" ? { reason: entry.reason, by: entry.by } : undefined;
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
      if (entry.kind === "results") {
        const id = `${run.id}-${entry.position}-results`;
        messages.push({ id, role: "user", text: "", results: entry });
      } else if (entry.kind === "company") {
        const id = `${run.id}-company`;
        messages.push({ id, role: "user", text: "", company: entry.model });
      } else if (entry.text !== null) {
        messages.push(said(run, entry));
      }
    }
    messages.push({
      id: run.id,
      role: "assistant",
      work,
      text: answer ?? partial ?? "",
      ending: turn,
    });
    return [...messages, ...after.map((note) => said(run, note))];
  });

/**
 * The answer that Continue and what goes on right now belong to. Words for a teammate can follow
 * it, and the run is still the one that waits.
 */
export const latestAnswer = (messages: Array<ChatMessage>) =>
  messages.findLast(({ role }) => role === "assistant");

/** Who writes in a shared thread, and which of them reads this. */
export interface Authors {
  me: string;
  names: Record<string, string>;
}

/** Absent in a thread of one person, unless an agent wrote there for someone. */
export const authorsOf = (
  { shared, events, names }: Conversation,
  me: { id: string; name: string },
): Authors | undefined =>
  shared || events.some((event) => "for" in event && event.for)
    ? { me: me.id, names: { [me.id]: me.name, ...names } }
    : undefined;

/** Who wrote a message, also when an agent did for a person. */
export const writerIn = (
  names: Record<string, string>,
  { by, for: person }: { by: string; for: string | null },
) => {
  const name = names[by] ?? "Someone";
  return person ? `${name}, working for ${names[person] ?? "someone"}` : name;
};

/** Who did something, for one reader. Only a shared thread has names. */
export const nameFor = (by: string, authors: Authors | undefined) =>
  !authors || by === authors.me ? "You" : (authors.names[by] ?? "Someone");

/** Whether the reader wrote a message, and what stands above it. */
export function headOf(
  { by, for: person, to }: Pick<Extract<ChatMessage, { role: "user" }>, "by" | "for" | "to">,
  authors: Authors | undefined,
): { isMine: boolean; isNote: boolean; head: string | undefined } {
  const isMine = !authors || by === undefined || by === authors.me;
  const author = authors?.names[by ?? authors.me];
  const name = person
    ? `${author ?? "Someone"}, working for ${authors?.names[person] ?? "someone"}`
    : author;
  if (to === undefined) {
    return { isMine, isNote: false, head: name };
  }
  const readers = formatNames(to.flatMap((id) => authors?.names[id] ?? []));
  const receivers = person ? "" : ` to ${readers || "a teammate"}`;
  return { isMine, isNote: true, head: `${name ?? "You"}${receivers} · starts no work` };
}

const said = (
  run: Run,
  entry: Extract<Entry, { kind: "message" | "note" | "continued" }>,
): ChatMessage => ({
  id: `${run.id}-${entry.position}`,
  role: "user",
  text: entry.text ?? "",
  by: entry.by,
  for: entry.kind === "continued" ? null : entry.for,
  skills: entry.kind === "note" ? undefined : entry.skills,
  files: entry.files,
  to: entry.kind === "note" ? entry.to : undefined,
});

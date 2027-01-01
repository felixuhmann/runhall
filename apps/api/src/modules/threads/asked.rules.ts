import type { AskInput, Conversation, Mention, SayInput } from "@company/shared";
import { isSameFiles } from "../files/files.rules.ts";
import type { RunEvent } from "../runs/runs.schemas.ts";

/** The agent that someone chose with `@`. */
export const handOff = (mention: Mention | undefined) =>
  mention?.kind === "agent" ? mention.id : null;

/** Whether words were for the same teammate or agent. Only a note is for teammates. */
const isForSame = (
  { kind, to, delegateTo }: { kind: string; to: Array<string>; delegateTo: string | null },
  mention: Mention | undefined,
) =>
  mention?.kind === "person"
    ? kind === "note" && to.includes(mention.id)
    : kind !== "note" && delegateTo === handOff(mention);

/** Whether a thread began with exactly this. A browser that heard nothing asks again. */
export function isSameStart(
  { events, shared, agent }: Pick<Conversation, "events" | "shared" | "agent">,
  by: string,
  asked: Pick<AskInput, "agentId" | "shared" | "question" | "files" | "mention">,
): boolean {
  const [first] = events;
  if (first?.kind !== "question" && first?.kind !== "note") {
    return false;
  }
  const { kind } = first;
  const sentTo = kind === "note" ? { to: first.to, delegateTo: null } : { ...first, to: [] };
  return (
    isForSame({ ...sentTo, kind }, asked.mention) &&
    first.text === asked.question &&
    first.by === by &&
    isSameFiles(first.files, asked.files) &&
    shared === asked.shared &&
    agent.id === asked.agentId
  );
}

/** Whether an event holds exactly these words. A browser that heard nothing sends them again. */
export function isSameWords(
  { kind, content }: RunEvent,
  by: string,
  words: Pick<SayInput, "text" | "files" | "mention">,
): boolean {
  if (!("by" in content && "text" in content && "files" in content)) {
    return false;
  }
  const to = "to" in content ? content.to : [];
  const delegateTo = "delegateTo" in content ? content.delegateTo : null;
  return (
    isForSame({ kind, to, delegateTo }, words.mention) &&
    content.by === by &&
    content.text === words.text &&
    isSameFiles(content.files, words.files)
  );
}

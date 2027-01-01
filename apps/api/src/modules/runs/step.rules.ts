import type { ThreadModel } from "@company/shared";
import { withoutNote } from "../agents/notes.rules.ts";
import { withNote } from "../agents/notes.text.ts";
import { messagesWithin } from "../threads/sharing.rules.ts";
import { findOlder } from "./compaction.text.ts";
import { contextSize, hasNewSummary } from "./context.rules.ts";
import { withoutOldReasoning } from "./history.rules.ts";
import { CONTEXT_SHARE } from "./limits.rules.ts";
import type { OfRun } from "./runs.schemas.ts";

/**
 * The thread as the next request of a run shows it, with what a summary could replace of it and
 * whether it fills the context window.
 */
export function historyFor(
  saved: Array<OfRun>,
  {
    runId,
    picked,
    contextWindow,
    onDevice,
    names,
    isShared,
    threadId,
    note,
  }: {
    runId: string;
    picked: ThreadModel;
    contextWindow: number | null;
    onDevice: boolean;
    names: ReadonlyMap<string, string>;
    isShared: boolean;
    /** Null when the model cannot read on in what was copied into the thread. */
    threadId: string | null;
    /** What the agent knows about the person whose words began the run. */
    note: { person: string; text: string } | null;
  },
) {
  const kept = withoutOldReasoning(saved, { runId, model: picked });
  const inOrder = (rows: typeof kept) =>
    messagesWithin(rows, names, isShared, { contextWindow, threadId, onDevice });
  const history = inOrder(kept);
  // Whoever writes next in a shared thread gets the summary too.
  const older = hasNewSummary(saved)
    ? null
    : findOlder(inOrder(kept.map((row) => ({ ...row, event: withoutNote(row.event) }))));
  const first = saved.find((row) => row.runId === runId);
  const messages = first && note ? withNote(history, first.position, note) : history;
  const isFull =
    contextWindow !== null && contextSize(saved, kept, messages) >= contextWindow * CONTEXT_SHARE;
  return { messages, older, isFull };
}

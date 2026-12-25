import type { CompleteInput, RewriteInput, WrittenText } from "@company/shared";
import { enter } from "./gate.ts";
import { requestModel } from "./model-request.ts";
import { findAskModel } from "./models.ts";
import { readPage } from "./pages.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

const COMPLETE = `You are a prose autocomplete engine for a rich text editor.
Given plain text before and after the cursor, output only the continuation: the words that should appear next if the author kept writing.

Rules:
- Plain text only. No markdown fences, no commentary.
- Do not repeat or quote text that already appears before the cursor.
- Prefer continuing the current sentence; add at most one short sentence unless the context clearly calls for more.
- If the cursor is mid-word, complete that word first, then continue only if it reads naturally.
- If the text before the cursor ends with a finished word and no space, start with a space.
- If nothing sensible can be suggested, return an empty string.`;

const REWRITE = `You revise a highlighted passage in a rich-text document.

Rules:
- Output ONLY the replacement passage — no quotation marks wrapping it, no markdown code fences, no preamble or explanation.
- Match the user's instruction precisely while keeping tone and voice consistent with the selected text unless they ask otherwise.
- Preserve factual content unless the instruction asks to change it.
- The passage is Markdown. Keep its formatting, links and addresses unless the instruction asks to change them.`;

const completePrompt = ({ before, after }: CompleteInput) => `TEXT_BEFORE_CURSOR:
"""
${before}
"""

TEXT_AFTER_CURSOR (context only; do not repeat it):
"""
${after}
"""

Return only the new completion text to insert at the cursor.`;

const rewritePrompt = ({ text, instruction }: RewriteInput) => `SELECTED_TEXT:
"""
${text}
"""

INSTRUCTION:
${instruction}`;

interface Place {
  workspaceId: string;
  pageId: string;
  /** Ends the request when the writer no longer waits for it. */
  signal: AbortSignal;
}

type AskModel = NonNullable<Awaited<ReturnType<typeof findAskModel>>>;

/** Counts toward the same budget as Ask. Returns null when the model gave no whole answer. */
async function write(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, signal }: Place,
  { ask, instructions, prompt }: { ask: AskModel; instructions: string; prompt: string },
): Promise<string | null> {
  const outcome = await requestModel({
    ask,
    instructions,
    messages: [{ role: "user", content: prompt }],
    signal,
    onProgress: () => Promise.resolve(),
  });
  if ("spent" in outcome && outcome.spent) {
    const { spent } = outcome;
    await enter(database, { userId: actor.id, workspaceId }, ({ records }) =>
      records.runs.addUsage(spent),
    );
  }
  return outcome.kind === "done" ? outcome.text : null;
}

/** Suggests how the text goes on. Without a model or a suggestion, the answer is empty. */
export async function complete(
  runtime: Runtime,
  actor: Actor,
  place: Place,
  input: CompleteInput,
): Promise<WrittenText> {
  // Everyone who can read a page can write in it.
  await readPage(runtime, actor, place);
  const ask = await findAskModel(runtime, actor.id, place.workspaceId);
  if (!ask || ask.isBudgetUsedUp) {
    return { text: "" };
  }
  const prompt = completePrompt(input);
  const text = await write(runtime, actor, place, { ask, instructions: COMPLETE, prompt });
  return { text: text ?? "" };
}

export async function rewrite(
  runtime: Runtime,
  actor: Actor,
  place: Place,
  input: RewriteInput,
): Promise<WrittenText> {
  // Everyone who can read a page can write in it.
  await readPage(runtime, actor, place);
  const ask = await findAskModel(runtime, actor.id, place.workspaceId);
  if (!ask) {
    throw new Problem("no_model");
  }
  if (ask.isBudgetUsedUp) {
    throw new Problem("budget_used_up");
  }
  const prompt = rewritePrompt(input);
  const text = await write(runtime, actor, place, { ask, instructions: REWRITE, prompt });
  if (text === null) {
    throw new Problem("model_failed");
  }
  return { text };
}

import type { BudgetUsedUp, CompleteInput, RewriteInput, WrittenText } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { findDefaultModel, refuse } from "../models/open-model.service.ts";
import { requestModel } from "../models/request.client.ts";
import { readPage } from "./pages.service.ts";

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

/** Counts for the writer, toward their budget and that of the provider, like the work of agents. */
async function write(
  runtime: Runtime,
  actor: Actor,
  place: Place,
  { instructions, prompt }: { instructions: string; prompt: string },
): Promise<
  WrittenText | { refusal: "no_model" | "model_removed" | "model_failed" | BudgetUsedUp }
> {
  const { workspaceId, signal } = place;
  // Everyone who can read a page can write in it.
  await readPage(runtime, actor, place);
  const found = await findDefaultModel(runtime, actor.id, workspaceId);
  if ("refusal" in found) {
    return found;
  }
  const outcome = await requestModel({
    ask: found.ask,
    instructions,
    messages: [{ role: "user", content: prompt }],
    signal,
    isWanted: () => Promise.resolve(true),
  });
  if ("spent" in outcome && outcome.spent) {
    const { spent } = outcome;
    const spender = { personId: actor.id, agentId: null, provider: found.ask.provider };
    await enter(runtime.database, { userId: actor.id, workspaceId }, ({ records }) =>
      records.models.addUsage(spender, spent),
    );
  }
  return outcome.kind === "done" ? { text: outcome.text } : { refusal: "model_failed" };
}

/** Suggests how the text goes on. Without a model or a suggestion, the answer is empty. */
export async function complete(
  runtime: Runtime,
  actor: Actor,
  place: Place,
  input: CompleteInput,
): Promise<WrittenText> {
  const prompt = completePrompt(input);
  const written = await write(runtime, actor, place, { instructions: COMPLETE, prompt });
  return "refusal" in written ? { text: "" } : written;
}

export async function rewrite(
  runtime: Runtime,
  actor: Actor,
  place: Place,
  input: RewriteInput,
): Promise<WrittenText> {
  const prompt = rewritePrompt(input);
  const written = await write(runtime, actor, place, { instructions: REWRITE, prompt });
  if ("refusal" in written) {
    throw refuse(written.refusal);
  }
  return written;
}

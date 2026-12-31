/**
 * The prompts and the transcript format come from the AI SDK, which does not export them:
 * https://github.com/vercel/ai/blob/main/packages/harness-ai-sdk/src/ai-sdk-compaction.ts
 *
 * Copyright 2023 Vercel, Inc.
 * Licensed under the Apache License, Version 2.0. http://www.apache.org/licenses/LICENSE-2.0
 *
 * Changed for Runhall: the transcript numbers its steps, keeps only the kinds of parts that occur
 * here and cuts tool results by the size of the context window.
 */
import { createSummaryMessage, extractSummary, mapToolResults, splitMessages } from "ai";
import type { ModelMessage, ToolResultPart } from "ai";

/** A message for the model and the position of the event it comes from. */
export type Placed = ModelMessage & { position: number; isReport?: boolean };

export const CHARS_PER_TOKEN = 4;
const KEEP_RECENT_TOKENS = 20_000;
/** Of all steps, when that is less. */
const KEEP_RECENT_SHARE = 0.25;
const TOOL_RESULT_CHARS = 2000;
const TOOL_RESULTS_SHARE = 0.5;

const SUMMARY_START =
  "The conversation history before this point was compacted into the following summary:\n\n<summary>\n";
const SUMMARY_END = "\n</summary>";

export const SUMMARY_INSTRUCTIONS = `You are a context summarization assistant. Your only task is to read a conversation transcript and produce a concise, structured handoff summary so another model can seamlessly continue the work.

Do NOT continue the conversation, answer user questions, or invoke tools. Output only the structured summary.`;

const INITIAL_PROMPT = `Summarize the conversation above using this exact structure:

## Goal
What the user is trying to accomplish.

## Constraints & Preferences
Important requirements, constraints, or user preferences mentioned.

## Progress
### Done
Completed work and verified outcomes.
### In Progress
Work currently underway.
### Blocked
Open blockers or unresolved issues.

## Key Decisions
Important technical or design decisions made and their rationale.

## Next Steps
Concrete next actions to continue the task.

## Critical Context
File paths, identifiers, commands, error messages, or facts needed to continue without repeating work.`;

const UPDATE_PROMPT = `Update the previous summary with the new conversation turns above using the same structure:

## Goal
## Constraints & Preferences
## Progress
### Done
### In Progress
### Blocked
## Key Decisions
## Next Steps
## Critical Context

Preserve still-relevant details from the previous summary, move newly completed items to Done, update In Progress and Next Steps, and omit obsolete details.`;

const FOCUS =
  "Additional focus: Keep what the pages say about the question, with the ID and title of each page and the number of the step it was read in.";

export const summaryMessage = (text: string) =>
  createSummaryMessage(SUMMARY_START + text + SUMMARY_END);

export const estimateTokens = (messages: ReadonlyArray<ModelMessage>) =>
  Math.ceil(
    messages.reduce((sum, { content }) => sum + JSON.stringify(content).length, 0) /
      CHARS_PER_TOKEN,
  );

function plain(output: ToolResultPart["output"]): string {
  return output.type === "text" || output.type === "error-text"
    ? output.value
    : JSON.stringify("value" in output ? output.value : output);
}

export function transcript(messages: ReadonlyArray<Placed>): string {
  const lines = messages.flatMap(({ position, role, content }) => {
    if (typeof content === "string") {
      return role === "user" ? `[User]: ${content}` : `[Step ${position}, assistant]: ${content}`;
    }
    return content.flatMap((part) => {
      switch (part.type) {
        case "text":
          return part.text ? `[Step ${position}, assistant]: ${part.text}` : [];
        case "tool-call":
          return `[Step ${position}, tool call]: ${part.toolName}(${JSON.stringify(part.input)})`;
        case "tool-result":
          return `[Step ${position}, tool result (${part.toolName})]: ${plain(part.output)}`;
        default:
          return [];
      }
    });
  });
  return lines.join("\n\n");
}

const canReplace = ({ role, isReport }: Placed) => role !== "user" || isReport;

/**
 * Finds the steps that a summary can replace, or null when there are none. The newest step always
 * stays, because the model has not seen its results yet. What the person said stays anyway.
 */
export function findOlder(messages: Array<Placed>) {
  const steps = messages.filter(canReplace);
  const newest = steps.at(-1)?.position;
  const { older } = splitMessages({
    messages,
    keepCurrentTurn: false,
    maxRecentTokens: Math.min(KEEP_RECENT_TOKENS, estimateTokens(steps) * KEEP_RECENT_SHARE),
    countTokens: (recent) =>
      estimateTokens(
        recent.filter((message) => canReplace(message) && message.position !== newest),
      ),
  });
  const upTo = older.findLast(canReplace)?.position;
  return upTo === undefined ? null : { older, upTo };
}

export function summaryPrompt(older: Array<Placed>, contextWindow: number | null): string {
  const { summary, messages } = extractSummary(older);
  const said = typeof summary?.content === "string" ? summary.content : "";
  const previous = said.slice(SUMMARY_START.length, -SUMMARY_END.length);
  const results = messages.filter(({ role }) => role === "tool").length;
  const limit = Math.max(
    TOOL_RESULT_CHARS,
    Math.floor(((contextWindow ?? 0) * CHARS_PER_TOKEN * TOOL_RESULTS_SHARE) / results),
  );
  const shortened = mapToolResults(messages, ({ output }) => {
    const text = plain(output);
    return text.length > limit
      ? {
          type: "text",
          value: `${text.slice(0, limit).toWellFormed()}\n[... ${text.length - limit} more characters truncated]`,
        }
      : undefined;
  });
  return [
    `<conversation>\n${transcript(shortened)}\n</conversation>`,
    ...(previous
      ? [`<previous-summary>\n${previous}\n</previous-summary>`, UPDATE_PROMPT]
      : [INITIAL_PROMPT]),
    FOCUS,
  ].join("\n\n");
}

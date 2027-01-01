import { MAC, modelKey } from "@company/shared";
import type { ThreadModel } from "@company/shared";
import type { AssistantModelMessage, ModelMessage, ToolModelMessage } from "ai";
import type { z } from "zod";
import { isLeftOut } from "../agents/notes.rules.ts";
import { toldOf } from "../computers/receipts.text.ts";
import { forModel } from "../connections/connected-tools.text.ts";
import { withoutReasoning } from "./reasoning.rules.ts";
import { STOPPED, UNKNOWN } from "./requests.text.ts";
import type { ContentOf, OfRun, RunEvent, Saved } from "./runs.schemas.ts";
import { isStep } from "./runs.schemas.ts";

/** The routine that caused the work which this event gives. Null when a person gave it. */
export function routineIn({ kind, content }: RunEvent): string | null {
  if (kind === "routine") {
    return content.routine.id;
  }
  return "routineId" in content ? content.routineId : null;
}

/** The person who gave the work of this event, or for whom an agent did. Null when a routine did. */
export function personIn({ content }: RunEvent): string | null {
  if ("for" in content && content.for !== null) {
    return content.for;
  }
  return "by" in content ? content.by : null;
}

/** Whether a person just did what begins a run with this event, and now waits for it. */
export const isAwaited = ({ kind, content }: RunEvent): boolean =>
  kind === "company" ||
  (kind === "routine" && content.startedBy === "hand") ||
  (kind === "decided" && content.for === null);

/** In the order the model learned it. What the person said during a step comes after that step. */
export function asLearned(saved: Array<Saved>): Array<Saved> {
  const ordered: Array<Saved> = [];
  let unseen: Array<Saved> = [];
  for (const row of saved) {
    if (row.event.kind === "step") {
      const { seen } = row.event.content;
      ordered.push(...unseen.filter(({ position }) => position <= seen), row);
      unseen = unseen.filter(({ position }) => position > seen);
    } else if (
      !["summary", "result", "learned", "sent", "waited", "spent"].includes(row.event.kind)
    ) {
      unseen.push(row);
    }
  }
  return [...ordered, ...unseen];
}

type Part = Exclude<(AssistantModelMessage | ToolModelMessage)["content"], string>[number];

/** As JSON, each line and quote of a command's output would be escaped. */
const inResult = (value: z.core.util.JSONType) =>
  typeof value === "string"
    ? ({ type: "text", value } as const)
    : ({ type: "json", value } as const);

export const partsOf = (messages: Array<ModelMessage>) =>
  messages.flatMap((message): Array<Part> => {
    if (typeof message.content === "string") {
      return [{ type: "text", text: message.content }];
    }
    return message.role === "assistant" || message.role === "tool" ? message.content : [];
  });

/** Reads already answered inside the step need no second result. `call` counts all of them from 1. */
export function openCalls(messages: Array<ModelMessage>) {
  const parts = partsOf(messages);
  const answered = new Set(
    parts.flatMap((part) => (part.type === "tool-result" ? [part.toolCallId] : [])),
  );
  return parts
    .filter((part) => part.type === "tool-call")
    .map((part, index) => ({ ...part, call: index + 1 }))
    .filter((part) => !answered.has(part.toolCallId));
}

/** What the model hears about a call. */
const outputOf = (result: ContentOf<"result">) => inResult(toldOf(forModel(result)));

/** The calls of a step that have a result by now, and what the model hears about each. */
export function answersIn(messages: Array<ModelMessage>, results: Array<ContentOf<"result">>) {
  return new Map([
    ...partsOf(messages).flatMap((part) =>
      part.type === "tool-result" ? [[part.toolCallId, part.output] as const] : [],
    ),
    ...results.map((result) => [result.toolCallId, outputOf(result)] as const),
  ]);
}

/** The model must always see the call and its reply together, even across a Stop or a summary. */
export function paired(
  messages: Array<ModelMessage>,
  results: Array<ContentOf<"result" | "sent" | "made">>,
): Array<ModelMessage> {
  const calls = openCalls(messages);
  if (!calls.length) {
    return messages;
  }
  const content: ToolModelMessage["content"] = calls.map(({ toolName, toolCallId }) => {
    const matching = results.filter((it) => it.toolCallId === toolCallId);
    // An approval's sent can follow the waiting result. The waiting text still belongs here.
    const result = matching.find((it) => "waitsFor" in it);
    return {
      type: "tool-result",
      toolName,
      toolCallId,
      output: result
        ? outputOf(result)
        : {
            type: "text",
            value: matching.length ? UNKNOWN : STOPPED,
          },
    };
  });
  return [...messages, { role: "tool", content }];
}

function callsOf({ event }: Saved): string | null {
  const calls =
    event.kind === "step"
      ? partsOf(event.content.messages).flatMap((part) =>
          part.type === "tool-call"
            ? // Two calls that are left out look alike and were not. Waiting for a long command is
              // no repetition either.
              [
                [
                  part.toolName,
                  part.toolName === "check_command" || isLeftOut(part.toolName, part.input)
                    ? part.toolCallId
                    : part.input,
                ],
              ]
            : [],
        )
      : [];
  return calls.length > 0 ? JSON.stringify(calls) : null;
}

/** How many steps in a row, up to the last of these events, made the same tool calls. */
export function repeatsOf(ordered: Array<Saved>): number {
  const last = ordered.at(-1);
  const calls = last ? callsOf(last) : null;
  return calls === null
    ? 0
    : ordered.length - 1 - ordered.findLastIndex((row) => callsOf(row) !== calls);
}

/** Whether something happened on the computer of the person. */
export const hasMacCalls = (saved: Array<Saved>): boolean =>
  saved.some(
    ({ event }) =>
      event.kind === "step" &&
      partsOf(event.content.messages).some(
        (part) => part.type === "tool-call" && part.toolName === MAC,
      ),
  );

/**
 * A model gets back what it thought only until its answer is done. Newer models refuse their old
 * reasoning once anything before it changed, and another model cannot read it.
 */
export function withoutOldReasoning<Row extends Saved & { runId: string }>(
  saved: Array<Row>,
  current: { runId: string; model: ThreadModel },
): Array<Row> {
  return saved.map((row) => {
    const { event, runId } = row;
    if (
      event.kind !== "step" ||
      (runId === current.runId && modelKey(event.content) === modelKey(current.model))
    ) {
      return row;
    }
    const messages = event.content.messages.map(withoutReasoning);
    return { ...row, event: { ...event, content: { ...event.content, messages } } };
  });
}

/** The calls of these steps that nobody had decided about before `position`. It never changes later. */
export function waitingIn(saved: Array<Saved>, steps: ReadonlySet<number>, position: number) {
  const before = saved.filter((row) => row.position < position);
  const over = new Set(
    before.flatMap(({ event }) =>
      event.kind === "decided" || event.kind === "closed" ? [event.content.requestId] : [],
    ),
  );
  const waiting = new Map(
    before.flatMap(({ event }) => {
      if (event.kind !== "result" || !event.content.waitsFor || !steps.has(event.content.step)) {
        return [];
      }
      const { waitsFor } = event.content;
      return over.has(waitsFor.requestId) ? [] : [[waitsFor.requestId, waitsFor] as const];
    }),
  );
  return [...waiting.values()];
}

/** What the harness of the session does not know, or what broke off its work. */
const ENDS_SESSION = new Set<RunEvent["kind"]>([
  "summary",
  "stopped",
  "waited",
  "continued",
  "company",
]);

/**
 * The session of a harness that ended with the last answer, for a turn of the same model on the same
 * device. After anything else that the harness does not know, a new one gets the whole thread. So it
 * does when work after that answer was lost or failed, because the session can have a part of it, and
 * when the note about the person is another one, because the session still has the old one.
 */
export function sessionOf(
  saved: Array<OfRun>,
  { runId, claim: current }: { runId: string; claim: number },
  model: ThreadModel,
  note: number | null,
): string | null {
  const index = saved.findLastIndex(isStep);
  const step = saved[index];
  if (step?.event.kind !== "step" || !("session" in step.event.content)) {
    return null;
  }
  const { content } = step.event;
  const isNext = current === (step.runId === runId ? content.claim : 1);
  // A run in between ended without an answer.
  const isBroken = saved
    .slice(index + 1)
    .some((row) => ENDS_SESSION.has(row.event.kind) || ![runId, step.runId].includes(row.runId));
  return isNext && !isBroken && content.note === note && modelKey(content) === modelKey(model)
    ? content.session
    : null;
}

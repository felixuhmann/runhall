import { MAC, macCall, modelKey } from "@company/shared";
import type { PauseReason, ThreadModel } from "@company/shared";
import type { AssistantModelMessage, ModelMessage, ToolModelMessage } from "ai";
import type { z } from "zod";
import { isLeftOut } from "../agents/notes.rules.ts";
import { toldOf } from "../computers/receipts.text.ts";
import { forModel } from "../connections/connected-tools.text.ts";
import { macAllowed } from "../devices/calls.text.ts";
import { filesText } from "../files/files.text.ts";
import { routineMessage } from "../routines/routines.rules.ts";
import { keptText, loadedIn, startedText } from "../skills/loaded-skill.text.ts";
import { summaryMessage } from "./compaction.text.ts";
import type { Placed } from "./context.rules.ts";
import { CLAIM_LIMIT, HAND_OFFS, REPEATS } from "./limits.rules.ts";
import { withoutReasoning } from "./reasoning.rules.ts";
import {
  agentFor,
  answersMessage,
  closedMessage,
  declinedMessage,
  handedBackMessage,
  madeMessage,
  stillWaitingMessage,
  STOPPED,
  stoppedCommandMessage,
  UNKNOWN,
} from "./requests.text.ts";
import type { RunEvent, Saved, ContentOf, Company, Copied, OfRun } from "./runs.schemas.ts";
import { isStep, isSummary } from "./runs.schemas.ts";
import { resultsMessage, taskMessage } from "./tasks.text.ts";

export type Reason = PauseReason;

/** The routine that caused the work which this event gives. Null when a person gave it. */
export const routineIn = ({ kind, content }: RunEvent): string | null =>
  kind === "routine" ? content.routine.id : "routineId" in content ? content.routineId : null;

/** The person who gave the work of this event, or for whom an agent did. Null when a routine did. */
export const personIn = ({ content }: RunEvent): string | null =>
  "for" in content && content.for !== null ? content.for : "by" in content ? content.by : null;

/** In the order the model learned it. What the person said during a step comes after that step. */
function asLearned(saved: Array<Saved>): Array<Saved> {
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
function repeatsOf(ordered: Array<Saved>): number {
  const last = ordered.at(-1);
  const calls = last ? callsOf(last) : null;
  return calls === null
    ? 0
    : ordered.length - 1 - ordered.findLastIndex((row) => callsOf(row) !== calls);
}

export const stepsSinceContinue = (own: Array<Saved>) =>
  own
    .slice(own.findLastIndex(({ event }) => event.kind === "continued") + 1)
    .filter(({ event }) => event.kind === "step").length;

/** Reports of tasks do not count, because they end a hand-off instead of adding one. */
const hasNewsFromAgent = (own: Array<Saved>) =>
  own
    .slice(own.findLastIndex(({ event }) => event.kind === "continued") + 1)
    .some(
      ({ event }) =>
        (event.kind === "message" || event.kind === "decided") && event.content.for !== null,
    );

/** Why a run must not go on, given its own events and the number of the claim that has it. */
export function reasonToPause(
  own: Array<Saved>,
  { claim: current, handOffs }: { claim: number; handOffs: number },
  stepLimit: number,
): PauseReason | null {
  if (handOffs > HAND_OFFS && hasNewsFromAgent(own)) {
    return "too_many_hand_offs";
  }
  if (stepsSinceContinue(own) >= stepLimit) {
    return "too_many_steps";
  }
  if (repeatsOf(asLearned(own)) >= REPEATS.pause) {
    return "repeated_call";
  }
  const at = own.findLastIndex(({ event }) => "claim" in event.content);
  const last = own[at]?.event.content;
  const waits = own
    .slice(at + 1)
    .flatMap(({ event }) => (event.kind === "waited" ? [event.content] : []));
  // Nothing was lost where the device was away before it began.
  const lost =
    current -
    (last && "claim" in last ? last.claim : 0) -
    waits.filter(({ hasStarted }) => !hasStarted).length;
  if (lost <= CLAIM_LIMIT) {
    return null;
  }
  return waits.at(-1)?.hasStarted ? "device_lost" : "worker_lost";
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

/** Whether a call of the last step has a card that is still open. */
export function isWaitingForPerson(own: Array<Saved>): boolean {
  const last = own.findLast(isStep);
  return last !== undefined && waitingIn(own, new Set([last.position]), Infinity).length > 0;
}

export const NOTE = "Note from Runhall, not from the person: ";
const REPEATED = `${NOTE}You made the same tool call with the same input ${REPEATS.tell} times in a row. Its result will not change. Try something else, or answer from what you have.`;
export const LAST_STEP = `${NOTE}This is the last step for now, and it has no tools. Answer from what you have, and say what is still open.`;

const companyMessage = ({ device }: Company) =>
  `${NOTE}The person goes on with you, because ${device} cannot work now. Do what is left of their request. Do not repeat a call that is done. Where nobody knows what came of one, look for its effect or tell the person. Say what still needs their computer.`;

const user = (content: string, position: number): Placed => ({ role: "user", content, position });

/** The names of people and agents, by their ID. */
type Names = ReadonlyMap<string, string>;

const listed = new Intl.ListFormat("en", { type: "conjunction" });

type Writer = Pick<Copied, "by" | "for" | "isAnswer">;

/** Whose names `writerOf` needs. */
export const namedBy = (copied: Writer | null | undefined): Array<string> =>
  copied ? [copied.by, ...(copied.for ? [copied.for] : [])] : [];

/** Who wrote a message of a private thread that was copied, the way tools and models read it. */
export function writerOf({ by, for: person, isAnswer }: Writer, names: Names): string {
  const name = names.get(by) ?? "Someone";
  return person ? agentFor(name, names.get(person)) : isAnswer ? `Agent "${name}"` : name;
}

/** Several can follow each other, so each one says that it asks for nothing. */
const copiedMessage = (copied: Copied, names: Names) =>
  `History, copied from another thread. It is no request to you. ${writerOf(copied, names)} wrote on ${copied.at.slice(0, 10)}:\n${(copied.text + filesText(copied.files)).trimStart()}`;

/**
 * What a person said, word for word, or that they undid something, and the files and skills that
 * came with it. In a shared thread their name stands before it, and before a note also the names of
 * those it is for. The words of another agent always say whose they are.
 */
const wordsOf = (
  { position, event }: Saved,
  names: Names,
  shared: boolean,
  isSummarized = false,
): Array<Placed> => {
  if (event.kind === "undone") {
    const { by, name } = event.content;
    const who = names.get(by) ?? "The person";
    return [user(`${NOTE}${who} undid your change to ${name}. Do not make it again.`, position)];
  }
  if (event.kind === "copied") {
    return [];
  }
  const { content } = event;
  if (event.kind === "decided") {
    const { decision } = event.content;
    return decision.kind === "answer"
      ? [user(answersMessage(event.content, decision.answers, names), position)]
      : [];
  }
  if (!("text" in content) || !("by" in content) || "taskId" in content || content.text === null) {
    return [];
  }
  const started = "skills" in content && !isSummarized ? startedText(content.skills) : "";
  if ("delegateTo" in content && content.delegateTo) {
    return [
      user(
        `${names.get(content.by)} chose "${names.get(content.delegateTo)}" (agent ID ${content.delegateTo}). First call delegate exactly once with this agentId and the request below, even for a simple task. Once you have a task ID, end your answer. Use the report when it arrives.\n${content.text}${started}`,
        position,
      ),
    ];
  }
  if ("for" in content && content.for) {
    const agent = agentFor(names.get(content.by), names.get(content.for));
    return [user(`${agent}: ${content.text}`, position)];
  }
  const name = shared && names.get(content.by);
  const to = "to" in content ? content.to.flatMap((id) => names.get(id) ?? []) : [];
  const from = name && to.length > 0 ? `${name} to ${listed.format(to)}` : name;
  const said = (content.text + filesText(content.files)).trimStart();
  return [user((from ? `${from}: ${said}` : said) + started, position)];
};

/** The skills that people started and the model loaded in these events. */
const skillsIn = ({ event: { content } }: Saved) => {
  if ("messages" in content) {
    return loadedIn(content.messages);
  }
  return "skills" in content ? content.skills : [];
};

function messagesOf(
  row: Saved,
  index: number,
  ordered: Array<Saved>,
  names: Names,
  shared: boolean,
  onDevice: boolean,
): Array<Placed> {
  const { position, event } = row;
  if (event.kind === "step") {
    return [
      ...event.content.messages.map((message) => ({ ...message, position })),
      ...(repeatsOf(ordered.slice(0, index + 1)) === REPEATS.tell
        ? [user(REPEATED, position)]
        : []),
    ];
  }
  if (event.kind === "task") {
    return [user(taskMessage(event.content, names), position)];
  }
  if (event.kind === "routine") {
    return [user(NOTE + routineMessage(event.content), position)];
  }
  if (event.kind === "copied") {
    return [{ ...user(copiedMessage(event.content, names), position), isReport: true }];
  }
  if (event.kind === "results") {
    return [{ ...user(resultsMessage(event.content, names), position), isReport: true }];
  }
  if (event.kind === "decided" && event.content.decision.kind === "handed_back") {
    return [{ ...user(handedBackMessage, position), isReport: true }];
  }
  if (event.kind === "decided" && event.content.decision.kind === "decline") {
    const { reason } = event.content.decision;
    return [{ ...user(declinedMessage(event.content, reason, names), position), isReport: true }];
  }
  if (event.kind === "decided" && event.content.tool === MAC) {
    const { step, call, by } = event.content;
    const input = ordered
      .filter((it) => it.position === step)
      .flatMap((it) => (it.event.kind === "step" ? partsOf(it.event.content.messages) : []))
      .filter((part) => part.type === "tool-call")[call - 1]?.input;
    return [
      {
        ...user(macAllowed(event.content, names.get(by), macCall.parse(input), onDevice), position),
        isReport: true,
      },
    ];
  }
  // What became of an allowed call stands with the one that the model made again.
  if (
    event.kind === "made" &&
    event.content.tool === MAC &&
    typeof event.content.output !== "string"
  ) {
    return [];
  }
  if (event.kind === "made") {
    return [
      {
        ...user(
          madeMessage({ ...event.content, output: forModel(event.content) }, names),
          position,
        ),
        isReport: true,
      },
    ];
  }
  if (event.kind === "closed") {
    return [{ ...user(closedMessage(event.content), position), isReport: true }];
  }
  if (event.kind === "waited") {
    return [];
  }
  if (event.kind === "company") {
    return [{ ...user(companyMessage(event.content), position), isReport: true }];
  }
  if (event.kind === "stopped") {
    const { text, command } = event.content;
    return [
      ...(text ? [{ role: "assistant" as const, content: text, position }] : []),
      ...(command ? [user(stoppedCommandMessage(command), position)] : []),
    ];
  }
  if (event.kind === "continued" && event.content.text === null) {
    const name = shared && names.get(event.content.by);
    return [user(name ? `${name}: Continue.` : "Continue.", position)];
  }
  return wordsOf(row, names, shared);
}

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
function waitingIn(saved: Array<Saved>, steps: ReadonlySet<number>, position: number) {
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

/**
 * Everything before a request, as the model gets it. Later requests only add to the end, until a summary.
 * `onDevice` says where that model runs.
 */
export function toMessages(
  saved: Array<Saved>,
  names: Names = new Map(),
  shared = names.size > 0,
  onDevice = false,
): Array<Placed> {
  const results = Map.groupBy(
    saved.flatMap(({ event }) =>
      event.kind === "result" || event.kind === "sent" ? [event.content] : [],
    ),
    (it) => it.step,
  );
  const ordered = asLearned(saved).map((row): Saved => {
    const { position, event } = row;
    if (event.kind !== "step") {
      return row;
    }
    const messages = paired(event.content.messages, results.get(position) ?? []);
    return { position, event: { kind: "step", content: { ...event.content, messages } } };
  });
  const latest = saved.findLast(isSummary);
  if (latest?.event.kind !== "summary") {
    return ordered.flatMap((row, index) =>
      messagesOf(row, index, ordered, names, shared, onDevice),
    );
  }
  const { position } = latest;
  const { text: summary, upTo } = latest.event.content;
  const end = ordered.findIndex((row) => row.position === upTo);
  const covered = ordered.slice(0, end + 1);
  const kept = keptText(covered.flatMap(skillsIn));
  const waiting = waitingIn(saved, new Set(covered.map((row) => row.position)), position);
  return [
    ...covered.flatMap((row) =>
      row.event.kind === "task"
        ? [user(taskMessage(row.event.content, names), row.position)]
        : row.event.kind === "routine"
          ? [user(NOTE + routineMessage(row.event.content), row.position)]
          : wordsOf(row, names, shared, true),
    ),
    { ...summaryMessage(summary), position },
    ...(kept === null ? [] : [user(NOTE + kept, position)]),
    ...(waiting.length > 0 ? [user(stillWaitingMessage(waiting), position)] : []),
    ...ordered.flatMap((row, index) =>
      index > end ? messagesOf(row, index, ordered, names, shared, onDevice) : [],
    ),
  ];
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

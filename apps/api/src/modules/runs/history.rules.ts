import {
  awaitedCommand,
  harnessName,
  lesson,
  MAC,
  macCall,
  modelKey,
  pauseReason,
  pickedModel,
  threadFile,
  undoneLesson,
} from "@company/shared";
import type {
  Change,
  ConversationEvent,
  PauseReason,
  Reply,
  Run,
  ThreadModel,
} from "@company/shared";
import { modelMessageSchema } from "ai";
import type { AssistantModelMessage, ModelMessage, ToolModelMessage } from "ai";
import { z } from "zod";
import { isAboutNote, isLeftOut, remembered } from "../agents/notes.rules.ts";
import { stoppedReceipt, toldOf } from "../computers/receipts.text.ts";
import { macAllowed } from "../devices/call-card.rules.ts";
import { filesText } from "../files/files.rules.ts";
import type { SentFile } from "../files/files.rules.ts";
import { routineMessage, routineStarted } from "../routines/routines.rules.ts";
import { keptText, loadedIn, startedSkill, startedText } from "../skills/loaded-skill.text.ts";
import type { StartedSkill } from "../skills/loaded-skill.text.ts";
import { changeBy, forModel, lookupOf, resultOf } from "../tools/results.text.ts";
import { estimateTokens, summaryMessage } from "./compaction.text.ts";
import type { Placed } from "./compaction.text.ts";
import { CLAIM_LIMIT, HAND_OFFS, REPEATS } from "./limits.rules.ts";
import { withoutReasoning } from "./reasoning.rules.ts";
import {
  agentFor,
  answersMessage,
  cardOf,
  closed,
  closedMessage,
  decided,
  declinedMessage,
  handedBackMessage,
  made,
  madeMessage,
  stillWaitingMessage,
  STOPPED,
  stoppedCommandMessage,
  UNKNOWN,
} from "./requests.text.ts";
import { assignment, reports, resultsMessage, taskMessage } from "./tasks.text.ts";

const text = z.object({ text: z.string() });
/** What came with the words, under the names it has in the thread. */
const files = z.array(threadFile);
/** What a person said, and the actor who said it. */
const words = text.extend({ by: z.uuid(), files });
/** `for` is the person an agent works for that wrote this. Null when a person wrote it. */
const written = words.extend({ for: z.uuid().nullable() });
/** `delegateTo` is the agent chosen with `@`, and `skills` are those started with `/`. */
const addressed = written.extend({
  /** The routine that caused it when an agent wrote it. Null when a person did or asked for it. */
  routineId: z.uuid().nullable(),
  delegateTo: z.uuid().nullable(),
  skills: z.array(startedSkill),
});
const claim = z.int();
/** What one finished model request reported. */
const request = z.object({
  model: z.string(),
  tokens: z.object({ input: z.number().nullable(), output: z.number().nullable() }),
  /** In US dollars. */
  cost: z.number().nullable(),
  milliseconds: z.number(),
  claim,
});
/** Two endpoints or devices can offer a model of the same name. */
const requested = <Shape extends z.ZodRawShape, Own extends z.ZodRawShape>(
  rest: Shape,
  onDevice: Own,
) =>
  z.union([
    request.extend({ connectionId: z.uuid(), ...rest }),
    request.extend({ deviceId: z.uuid(), harness: harnessName, ...onDevice, ...rest }),
  ]);

const runEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("task"), content: assignment }),
  z.object({ kind: z.literal("routine"), content: routineStarted }),
  z.object({ kind: z.literal("results"), content: reports }),
  z.object({
    kind: z.literal("result"),
    content: z.object({
      step: z.int(),
      toolCallId: z.string(),
      tool: z.string(),
      output: z.json(),
      /** The card that a person decides about, which the same call can have opened before. */
      waitsFor: cardOf.nullable(),
    }),
  }),
  z.object({ kind: z.literal("decided"), content: decided }),
  z.object({
    kind: z.literal("sent"),
    content: z.object({ step: z.int(), toolCallId: z.string(), detail: z.json() }),
  }),
  z.object({ kind: z.literal("made"), content: made }),
  z.object({ kind: z.literal("closed"), content: closed }),
  /** Begins a run. Only a follow-up has the ID that the browser gave it. */
  z.object({
    kind: z.literal("question"),
    content: addressed.extend({ id: z.string().optional() }),
  }),
  /** Joins the run under way, which then goes on after its answer. */
  z.object({ kind: z.literal("message"), content: addressed.extend({ id: z.string() }) }),
  /**
   * Words for the teammates in `to`, in a shared thread, or those of another agent, which name
   * nobody. They start nothing and keep no run open.
   */
  z.object({
    kind: z.literal("note"),
    content: written.extend({ id: z.string(), to: z.array(z.uuid()) }),
  }),
  z.object({
    kind: z.literal("step"),
    content: requested(
      {
        /** The whole reply with its reasoning and tool results, because some providers need it back. */
        messages: z.array(modelMessageSchema),
        instructions: z.int(),
        /** The newest version of the note about the person that its request had shown. */
        note: z.int().nullable(),
        /** The position of the newest event when it began. */
        seen: z.int(),
      },
      /** The session of the harness that ended with it. Null for a step that was not the last one. */
      { session: z.string().nullable() },
    ),
  }),
  /** Stands for everything up to and with the step at `upTo`, apart from what the person said. */
  z.object({
    kind: z.literal("summary"),
    content: requested({ text: z.string(), upTo: z.int() }, {}),
  }),
  /**
   * What an answer on a device cost, when the device knew it only after the step with its calls. Nobody
   * sees more of it than the sum.
   */
  z.object({ kind: z.literal("spent"), content: requested({}, {}) }),
  /** `command` is the one that it waited for. */
  z.object({
    kind: z.literal("stopped"),
    content: text.extend({ command: awaitedCommand.nullable() }),
  }),
  /** The agent hears about it as the result of its call, or never when it only looked back. */
  z.object({ kind: z.literal("learned"), content: lesson }),
  /** `name` is that of the lesson. */
  z.object({ kind: z.literal("undone"), content: undoneLesson.extend({ name: z.string() }) }),
  z.object({
    kind: z.literal("continued"),
    content: z.object({
      id: z.string(),
      text: z.string().nullable(),
      delegateTo: z.uuid().nullable(),
      /** Why it had been paused. */
      reason: pauseReason,
      claim,
      by: z.uuid(),
      skills: z.array(startedSkill),
      files,
    }),
  }),
  /**
   * The run waits for its device from here on. `hasStarted` says that the device had begun to work on
   * something that no step says. It may have cost something, so it counts like a lost worker.
   */
  z.object({
    kind: z.literal("waited"),
    content: z.object({ deviceId: z.uuid(), hasStarted: z.boolean() }),
  }),
  /**
   * Begins a run on a model of the workspace, which goes on with the work of the run `from` on `device`.
   * That is its name, because it can be gone later. After a question it says that the thread left the
   * device with that.
   */
  z.object({
    kind: z.literal("company"),
    content: z.object({
      id: z.string(),
      by: z.uuid(),
      from: z.object({ runId: z.uuid(), claim }),
      device: z.string(),
      picked: pickedModel,
    }),
  }),
  /**
   * A message of a private thread that its person shared as this one. It is history and began nothing
   * here. `at` is when it was written there.
   */
  z.object({
    kind: z.literal("copied"),
    content: written.extend({
      /** Whether an agent answered with it. */
      isAnswer: z.boolean(),
      at: z.iso.datetime(),
      /** Tells the same request from another one with this ID. Only the first message has it. */
      request: z.string().nullable(),
    }),
  }),
]);
export type Draft = NonNullable<Run["draft"]>;
export type Reason = PauseReason;
export type RunEvent = z.infer<typeof runEvent>;
export type ContentOf<Kind extends RunEvent["kind"]> = Extract<RunEvent, { kind: Kind }>["content"];
export type Step = ContentOf<"step">;
export type Summary = ContentOf<"summary">;
export type Cost = ContentOf<"spent">;
export type Copied = ContentOf<"copied">;
export type Waited = ContentOf<"waited">;
export type Company = ContentOf<"company">;
export interface Saved {
  position: number;
  event: RunEvent;
}

/** The routine that caused the work which this event gives. Null when a person gave it. */
export const routineIn = ({ kind, content }: RunEvent): string | null =>
  kind === "routine" ? content.routine.id : "routineId" in content ? content.routineId : null;

/** The person who gave the work of this event, or for whom an agent did. Null when a routine did. */
export const personIn = ({ content }: RunEvent): string | null =>
  "for" in content && content.for !== null ? content.for : "by" in content ? content.by : null;

export const readEvent = (stored: { kind: string; content: unknown }): RunEvent =>
  runEvent.parse(stored);

/** Whoever said something in these events, or was told something. */
export const namedIn = (saved: Array<Saved>): Array<string> => [
  ...new Set(
    saved.flatMap(({ event: { content } }) => [
      ...("by" in content ? [content.by] : []),
      ...("delegateTo" in content && content.delegateTo ? [content.delegateTo] : []),
      ...("for" in content && content.for ? [content.for] : []),
      ...("done" in content ? [...content.done, ...content.waiting].map((it) => it.agent) : []),
      ...("to" in content ? content.to : []),
    ]),
  ),
];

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

const partsOf = (messages: Array<ModelMessage>) =>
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

const isSummary = ({ event }: Saved) => event.kind === "summary";
const isStep = ({ event }: Saved) => event.kind === "step";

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

/** What the model requests that finished cost. */
const requestsIn = (saved: Array<Saved>) =>
  saved.flatMap(({ event }) =>
    event.kind === "step" || event.kind === "summary" || event.kind === "spent"
      ? [event.content]
      : [],
  );

/** What a request used. An endpoint that reports nothing counts as none. */
export const tokensOf = ({ tokens: { input, output } }: Pick<Step, "tokens">) =>
  (input ?? 0) + (output ?? 0);

/** Whether there is a summary that no step has used yet. */
export const hasNewSummary = (saved: Array<Saved>) =>
  saved.findLastIndex(isSummary) > saved.findLastIndex(isStep);

type OfRun = Saved & { runId: string };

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

const stepMessages = (rows: Array<Saved>) =>
  rows.flatMap(({ event }) => (event.kind === "step" ? event.content.messages : []));

/**
 * Tokens in the next request. The endpoint counted all but what came after the last reply. When
 * that reply ended an answer, it also counted the reasoning of that answer, which `kept` no longer
 * has.
 */
export function contextSize(
  saved: Array<OfRun>,
  kept: Array<OfRun>,
  messages: Array<Placed>,
): number {
  const start = saved.findLastIndex(isSummary) + 1;
  const counted = saved.slice(start).findLast(({ event }) => event.kind === "step");
  const tokens = counted?.event.kind === "step" ? tokensOf(counted.event.content) : 0;
  if (!counted || !tokens) {
    return estimateTokens(messages);
  }
  const isLeftOut = !kept.includes(counted);
  const ofAnswer = (rows: Array<OfRun>) =>
    isLeftOut ? stepMessages(rows.slice(start).filter(({ runId }) => runId === counted.runId)) : [];
  const since = messages.findLastIndex(({ role }) => role === "assistant") + 1;
  return (
    tokens -
    (estimateTokens(ofAnswer(saved)) - estimateTokens(ofAnswer(kept))) +
    estimateTokens(messages.slice(since))
  );
}

/**
 * What a run used. `isCutOff` says that one of its requests ended without a report. Those on a
 * device cost nothing, so they do not make the cost unknown.
 */
export function usedBy(own: Array<Saved>, isCutOff: boolean): Run["used"] {
  const requests = requestsIn(own);
  const paid = requests.filter((request) => "connectionId" in request);
  const costs = paid.flatMap(({ cost }) => cost ?? []);
  const usd =
    costs.length > 0 && costs.length === paid.length
      ? costs.reduce((sum, cost) => sum + cost, 0)
      : null;
  return {
    usd,
    tokens: requests.reduce((sum, request) => sum + tokensOf(request), 0),
    isAtLeast:
      isCutOff ||
      (usd === null &&
        requests.some(
          ({ cost, tokens }) => cost === null && tokens.input === null && tokens.output === null,
        )),
  };
}

const named = (skills: Array<StartedSkill>) =>
  skills.map(({ id, name, version }) => ({ id, name, version }));

function changeOf(event: Extract<RunEvent, { kind: "result" }>, forId: string): Change | null {
  if (event.content.waitsFor) {
    return null;
  }
  if (isAboutNote(event)) {
    const { data } = remembered.safeParse(event.content.output);
    return { kind: "note", about: forId, isSaved: data?.isSaved ?? false };
  }
  return changeBy(event.content);
}

/** Null for what only the card shows. */
export function toScreen({
  position,
  event,
  runId,
  forId,
}: OfRun & { forId: string }): ConversationEvent | null {
  const { kind, content } = event;
  switch (kind) {
    case "question":
    case "message":
      return {
        position,
        kind,
        text: content.text,
        by: content.by,
        for: content.for,
        delegateTo: content.delegateTo,
        skills: named(content.skills),
        files: content.files,
      };
    case "result":
      return { position, kind, change: changeOf(event, forId) };
    case "made": {
      const change = content.tool === MAC ? null : changeBy(content);
      const isChanged =
        change &&
        (change.kind !== "page" || change.page) &&
        (change.kind !== "issue" || change.issue) &&
        (change.kind !== "project" || change.project) &&
        (change.kind !== "customer" || change.customer) &&
        (change.kind !== "label" || change.isDone) &&
        (change.kind !== "salesSettings" || change.isDone) &&
        (change.kind !== "trash" || change.item) &&
        (change.kind !== "routine" || change.routine) &&
        (change.kind !== "thread" || change.thread);
      return isChanged ? { position, kind: "result", change } : null;
    }
    case "sent":
    case "closed":
    case "waited":
    case "spent":
      return null;
    case "company":
      return {
        position,
        kind,
        runId,
        by: content.by,
        device: content.device,
        model: content.picked.model,
      };
    case "decided":
      return { position, kind, runId, requestId: content.requestId };
    case "results":
      return {
        position,
        kind,
        runId,
        done: content.done.map(({ taskId, state, files }) => ({ taskId, state, files })),
        waiting: content.waiting.map(({ taskId, reason, questions }) => ({
          taskId,
          state: questions.length > 0 ? "asks" : reason === "request" ? "undecided" : "paused",
        })),
      };
    case "task":
      return {
        position,
        kind,
        text: content.text,
        by: content.by,
        for: content.for,
        files: content.files,
      };
    case "routine": {
      const { routine, text, at, startedBy, happened, isBack, late } = content;
      const lateAt = late?.at ?? null;
      return { position, kind, routine, text, at, startedBy, happened, isBack, lateAt };
    }
    case "step":
      return { position, kind, ...replyOf(content.messages) };
    case "summary":
      return { position, kind, text: content.text, upTo: content.upTo };
    case "continued":
      return {
        position,
        kind,
        text: content.text,
        reason: content.reason,
        by: content.by,
        delegateTo: content.delegateTo,
        skills: named(content.skills),
        files: content.files,
      };
    case "stopped":
      return {
        position,
        kind,
        text: content.text,
        change: content.command && stoppedReceipt(content.command).shown,
      };
    case "note":
      return {
        position,
        kind,
        text: content.text,
        by: content.by,
        for: content.for,
        to: content.to,
        files: content.files,
      };
    case "learned":
      return { position, kind, ...content };
    case "undone":
      return { position, kind, lesson: content.lesson, by: content.by };
    case "copied": {
      const { request: _, ...shown } = content;
      return { position, kind, ...shown, sharedBy: forId };
    }
  }
}

function lookupsOf(messages: Array<ModelMessage>) {
  const parts = partsOf(messages);
  const results = new Map(
    parts.flatMap((part) => (part.type === "tool-result" ? [[part.toolCallId, part.output]] : [])),
  );
  return parts.flatMap((part) => {
    if (part.type !== "tool-call") {
      return [];
    }
    const stored = results.get(part.toolCallId);
    const output = stored && "value" in stored ? stored.value : null;
    const lookup = lookupOf(part, output);
    return lookup ? [{ lookup, output }] : [];
  });
}

export const replyOf = (messages: Array<ModelMessage>): Reply => ({
  text: partsOf(messages)
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(""),
  lookups: lookupsOf(messages).map(({ lookup }) => lookup),
});

/**
 * What people and agents wrote, for the search and for agents that read a thread. Never what a tool
 * was asked or answered: that would find every page an agent ever read, and what it noted about a
 * person. A report stands in the thread it comes from.
 */
export function wordsIn({ kind, content }: RunEvent): string {
  switch (kind) {
    case "task":
      return `${content.title}\n\n${content.text}`;
    case "step":
      return replyOf(content.messages).text;
    case "question":
    case "message":
    case "note":
    case "stopped":
    case "copied":
      return content.text;
    case "continued":
      return content.text ?? "";
    case "decided": {
      const { decision } = content;
      return decision.kind === "answer"
        ? decision.answers.map(({ question, text }) => `${question}\n${text}`).join("\n\n")
        : decision.kind === "decline"
          ? (decision.reason ?? "")
          : "";
    }
    // Each run repeats the instruction.
    case "routine":
    case "sent":
    case "result":
    case "made":
    case "closed":
    case "results":
    case "summary":
    case "learned":
    case "undone":
    case "waited":
    case "spent":
    case "company":
      return "";
  }
}

/** What the agent attached to its answers. */
export const attachedIn = (saved: Array<Saved>): Array<SentFile> =>
  saved.flatMap(({ event }) => {
    const change =
      event.kind === "result" || event.kind === "made" ? changeBy(event.content) : null;
    return change?.kind === "file" ? [change.file] : [];
  });

/** What the lookups of a step gave the model, or a call that changed something. */
export const resultsIn = ({ kind, content }: RunEvent): Array<string> =>
  kind === "step"
    ? lookupsOf(content.messages).map(({ output }) => resultOf(output))
    : kind === "result" || kind === "made"
      ? [resultOf(content.output, content.tool)]
      : kind === "stopped" && content.command
        ? [resultOf(stoppedReceipt(content.command))]
        : [];

import {
  awaitedCommand,
  harnessName,
  lesson,
  pauseReason,
  pickedModel,
  threadFile,
  undoneLesson,
} from "@company/shared";
import type { Run } from "@company/shared";
import { modelMessageSchema } from "ai";
import { z } from "zod";
import { routineStarted } from "../routines/routines.rules.ts";
import { startedSkill } from "../skills/skills.schemas.ts";
import { cardOf, closed, decided, made } from "./requests.schemas.ts";
import { assignment, reports } from "./tasks.schemas.ts";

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

export const isSummary = ({ event }: Saved) => event.kind === "summary";
export const isStep = ({ event }: Saved) => event.kind === "step";

export type OfRun = Saved & { runId: string };

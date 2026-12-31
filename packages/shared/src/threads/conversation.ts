import { z } from "zod";
import { newPassword } from "../accounts/account.ts";
import { sentFileIds, files } from "../files/file.ts";
import { lesson, undoneLesson } from "../learning/lesson.ts";
import { threadModel, pickedModel } from "../models/model.ts";
import { namedAgent, mention } from "../names.ts";
import { email, id, instant, name, messageText } from "../primitives.ts";
import { happened } from "../routines/happened.ts";
import { routineRef, routineStart } from "../routines/ref.ts";
import { startedSkillIds } from "../skills/skill.ts";
import { requestCard } from "./request.ts";
import { position, reply, pauseReason, task, run } from "./run.ts";
import { runSkill, change } from "./step.ts";

export const signUpInput = z.object({ name, email, password: newPassword });
export const signInInput = z.object({ email, password: z.string().min(1, "Enter your password.") });
export const requestResetInput = z.object({ email });
export const resetPasswordInput = z.object({ newPassword });

const saysSomething = (text: string, files: Array<unknown>) => text !== "" || files.length > 0;

export const askInput = z
  .object({
    mention: mention.optional(),
    agentId: id,
    shared: z.boolean(),
    question: messageText,
    files: sentFileIds,
    /** Those the question starts with `/`, also ones that the agent has not switched on. */
    skills: startedSkillIds,
    model: threadModel.optional(),
  })
  .refine(({ question, files }) => saysSomething(question, files), "Enter a question.");
/**
 * `id` is new for each thing someone says, and stays the same when they send the request again. When
 * `text` is null, it only continues a paused run and brings no files. `model` is for a thread whose
 * model was removed.
 */
export const sayInput = z
  .object({
    id,
    mention: mention.optional(),
    text: messageText.nullable(),
    files: sentFileIds,
    /** Those the text starts with `/`. */
    skills: startedSkillIds,
    model: threadModel.optional(),
  })
  .refine(
    ({ text, files }) => (text === null ? files.length === 0 : saysSomething(text, files)),
    "Enter a message.",
  );

/** Names the run, because a follow-up may have begun since. */
export const stopInput = z.object({ runId: id });

/**
 * Goes on with a model of the workspace. `runId` and `claim` are of the run that the person saw wait or
 * pause, so that nothing happens when it went on since. The browser chose `id`.
 */
export const companyInput = z.object({ id, runId: id, claim: z.int(), model: pickedModel });

/** The skills that someone started with their words. */
const startedSkills = z.array(runSkill);
/**
 * The part of an event that people in the thread see, in the order it happened. `by` is whoever
 * said it, `to` whoever a note is for, and `names` of the conversation has their names. When an agent
 * wrote into the thread, `for` is the person it works for. Otherwise it is null.
 */
const conversationEvent = z.discriminatedUnion("kind", [
  z.object({ position, kind: z.literal("task"), text: z.string(), by: id, for: id, files }),
  /**
   * A routine began the thread with this instruction and for this time, or came back to it. A person can
   * start one by hand. `happened` is what started it, or null for a time or a person. `news` is how many
   * things were new when that started it.
   */
  z.object({
    position,
    kind: z.literal("routine"),
    routine: routineRef,
    text: z.string(),
    at: instant,
    startedBy: routineStart,
    happened: happened.nullable(),
    news: z.int().nullable(),
    isBack: z.boolean(),
    /** When it really began, for one that came late because Runhall was off or its thread was busy. */
    lateAt: instant.nullable(),
  }),
  /**
   * The tasks of the run `runId` whose results came back here, and those that still wait: with a
   * question that the agent here may answer, for the decision of a person, or paused.
   */
  z.object({
    position,
    kind: z.literal("results"),
    runId: id,
    done: z.array(z.object({ taskId: id, state: z.enum(["complete", "stopped"]), files })),
    waiting: z.array(z.object({ taskId: id, state: z.enum(["asks", "undecided", "paused"]) })),
  }),
  /** A call that changes something has ended. Null when the change shows elsewhere or not at all. */
  z.object({ position, kind: z.literal("result"), change: change.nullable() }),
  /** Someone decided about a card. */
  z.object({ position, kind: z.literal("decided"), runId: id, requestId: id }),
  z.object({
    position,
    kind: z.literal("question"),
    text: z.string(),
    by: id,
    for: id.nullable(),
    delegateTo: id.nullable(),
    skills: startedSkills,
    files,
  }),
  /** Something a person added while the run was going on. */
  z.object({
    position,
    kind: z.literal("message"),
    text: z.string(),
    by: id,
    for: id.nullable(),
    delegateTo: id.nullable(),
    skills: startedSkills,
    files,
  }),
  /**
   * Words for the teammates in `to`, which begin with @ and their name, or a note of another agent,
   * which names nobody. They start nothing.
   */
  z.object({
    position,
    kind: z.literal("note"),
    text: z.string(),
    by: id,
    for: id.nullable(),
    to: z.array(id),
    files,
  }),
  /** A step without lookups is an answer. Another one can follow after a message or Continue. */
  reply.extend({ position, kind: z.literal("step") }),
  /** From here on, the model works with this text instead of the steps up to and with `upTo`. */
  z.object({ position, kind: z.literal("summary"), text: z.string(), upTo: position }),
  /** The person chose Continue after the run had paused for this reason. */
  z.object({
    position,
    kind: z.literal("continued"),
    delegateTo: id.nullable(),
    text: z.string().nullable(),
    reason: pauseReason,
    by: id,
    skills: startedSkills,
    files,
  }),
  /**
   * Begins the run `runId`, or stands after its question. Its person went on with a model of the
   * workspace after `device`, the name of the computer that the thread had run on.
   */
  z.object({
    position,
    kind: z.literal("company"),
    runId: id,
    by: id,
    device: z.string(),
    model: z.string(),
  }),
  /** `change` is about the command that it waited for. */
  z.object({
    position,
    kind: z.literal("stopped"),
    text: z.string(),
    change: change.nullable(),
  }),
  lesson.extend({ position, kind: z.literal("learned") }),
  undoneLesson.extend({ position, kind: z.literal("undone") }),
  /**
   * A message of the private thread that `sharedBy` shared as this one. It is history. `at` is when
   * it was written there, and `isAnswer` says that the agent in `by` answered with it.
   */
  z.object({
    position,
    kind: z.literal("copied"),
    text: z.string(),
    by: id,
    for: id.nullable(),
    isAnswer: z.boolean(),
    at: instant,
    files,
    sharedBy: id,
  }),
]);

export const conversation = z.object({
  tasks: z.array(task),
  /** Its own and those of tasks that began here, oldest first. */
  requests: z.array(requestCard),
  id,
  agent: namedAgent.extend({ kind: z.enum(["private", "public"]) }),
  /** Whether everyone who can use the agent sees it and can write in it. */
  shared: z.boolean(),
  /** The names of those who said something in `events`, by their ID. */
  names: z.record(id, z.string()),
  /**
   * Null once its model or device was removed, and in a copy for an agent without one. The next
   * follow-up or Continue then needs another one.
   */
  model: threadModel.nullable(),
  /** The name of the computer it runs on. Null for a model of the workspace. */
  device: z.string().nullable(),
  /** A `question`, `routine` or `company`, or `results` or `decided` of a new run, begins the events of the next. */
  events: z.array(conversationEvent),
  /** The runs of earlier questions, oldest first. They are complete or stopped. */
  earlier: z.array(run),
  /** The run of the newest question. */
  run,
  /** Whether the agent looks back at its longer work, or is about to, and may add what it learned. */
  isLookingBack: z.boolean(),
});

export type AskInput = z.infer<typeof askInput>;
export type SayInput = z.infer<typeof sayInput>;
export type StopInput = z.infer<typeof stopInput>;
export type CompanyInput = z.infer<typeof companyInput>;
export type ConversationEvent = z.infer<typeof conversationEvent>;
export type Conversation = z.infer<typeof conversation>;

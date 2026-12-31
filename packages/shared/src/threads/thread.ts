import { z } from "zod";
import { namedAgent, aboutSales } from "../names.ts";
import { UNPRINTABLE, id, instant, printable, lastSeen } from "../primitives.ts";
import { routineRef } from "../routines/ref.ts";
import { runStatus } from "./run.ts";

/** How much of its first message names a thread without a title. */
export const THREAD_NAME_LENGTH = 200;

export const threadPlace = z.enum(["active", "snoozed", "settled"]);
const threadPerson = z.object({ userId: id, name: z.string() });
/** A thread as the lists show it. */
export const thread = z.object({
  id,
  /** What someone called it. Null shows `question`. */
  title: z.string().nullable(),
  /** How its first message begins. */
  question: z.string(),
  agent: namedAgent,
  /** The name of its model. Null once that one was removed. */
  model: z.string().nullable(),
  /** The name of the computer it runs on. Null for a model of the workspace. */
  device: z.string().nullable(),
  shared: z.boolean(),
  /** Who started it, and whether that is the caller. */
  starter: z.string(),
  isYours: z.boolean(),
  /** Who is responsible for it, by name. Never empty. */
  owners: z.array(threadPerson),
  status: runStatus,
  /** Whether its work goes on by itself once `device` is back. */
  waitsForDevice: z.boolean(),
  /** Whether a card in it or in a task below waits for a person. It is why a snoozed one came back. */
  isWaiting: z.boolean(),
  /** The issue that it is the work on. Null for any other thread, and while the issue is in Trash. */
  issueNumber: z.int().nullable(),
  /** The company or deal that it is the work on, by the same rule. */
  sales: aboutSales.nullable(),
  /** The routine that opened it for a run. Null for any other thread, and once that was deleted. */
  routine: routineRef.nullable(),
  /**
   * The routines that answer here, and when each runs next. A time that has passed waits for this
   * thread. It is null for one that only comes back when something happens.
   */
  returns: z.array(routineRef.extend({ nextAt: instant.nullable() })),
  /** When something last happened in it, or a snooze ended. */
  at: instant,
  /** `by` is the person or agent that put it there. Null when it settled after seven quiet days. */
  place: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("active") }),
    z.object({ kind: z.literal("snoozed"), until: instant, by: z.string() }),
    z.object({ kind: z.literal("settled"), by: z.string().nullable(), at: instant }),
  ]),
  /** Rises when a person writes, work fails, or someone snoozes, settles or wakes the thread. */
  revision: z.int(),
});
/** The work of an agent on an issue, a company or a deal. */
export const workThread = thread.pick({
  id: true,
  agent: true,
  status: true,
  waitsForDevice: true,
  isWaiting: true,
  at: true,
});
export type WorkThread = z.infer<typeof workThread>;
/** What someone calls a thread. Empty takes the name away. */
export const threadTitle = z
  .string()
  .trim()
  .max(120, "Use 120 characters or fewer.")
  .regex(printable, UNPRINTABLE);
/**
 * Changes a thread for everyone in it. `base` is what the person saw: the title for a new name, and
 * the `revision` for the rest.
 */
export const organizeInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), title: threadTitle, base: z.string().nullable() }),
  z.object({ action: z.literal("snooze"), until: instant, base: z.int() }),
  z.object({ action: z.literal("settle"), base: z.int() }),
  /** Ends a snooze, and reopens a settled thread. */
  z.object({ action: z.literal("wake"), base: z.int() }),
  /** Takes back a snooze or Settle. `snoozedUntil` is the snooze it had before. */
  z.object({ action: z.literal("undo"), snoozedUntil: instant.nullable(), base: z.int() }),
  /** Adds an owner. Naming someone else gives up the caller's own place. */
  z.object({ action: z.literal("assign"), userId: id }),
]);
export const threadPeople = z.array(threadPerson);

/** `after` is the `next` of the page before, or null for the first page. */
export const conversationsInput = z.object({
  /** Null for the threads of all agents. */
  agentId: id.nullable(),
  place: threadPlace,
  after: lastSeen.nullable(),
});
export const conversationList = z.object({
  conversations: z.array(thread),
  /** How many there are in each place. */
  counts: z.record(threadPlace, z.int()),
  /** Null on the last page. */
  next: lastSeen.nullable(),
});

/** `through` is from the newest item that the caller saw. Anything after it stays news. */
export const readInput = z.object({ through: instant });

export type ThreadPlace = z.infer<typeof threadPlace>;
export type Thread = z.infer<typeof thread>;
export type OrganizeInput = z.infer<typeof organizeInput>;
export type ThreadPeople = z.infer<typeof threadPeople>;
export type ConversationsInput = z.infer<typeof conversationsInput>;
export type ConversationList = z.infer<typeof conversationList>;
export type ReadInput = z.infer<typeof readInput>;

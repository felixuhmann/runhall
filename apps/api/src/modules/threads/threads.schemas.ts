import { lastSeen, searchInput, threadPlace } from "@company/shared";
import { z } from "zod";
import { handedOver } from "../computers/computers.schemas.ts";

/** The largest INTEGER in PostgreSQL. Looking up a larger position fails instead of finding nothing. */
const MAX_POSITION = 2_147_483_647;
export const readStepTool = {
  input: z.object({
    step: z.int().positive().max(MAX_POSITION),
    toolCallId: z.string().optional(),
    from: z.int().min(0).optional(),
  }),
};

const threadStatus = z.enum(["working", "waiting", "idle"]);
export type ThreadStatus = z.infer<typeof threadStatus>;
/** Lower case, because threads are locked in the order of their IDs. */
const threadId = z.uuid().toLowerCase();
/** Only what was copied from a private thread has it, and says so. */
const history = z.string().optional();
const threadName = z.object({ id: z.string(), title: z.string(), agentId: z.string() });
/**
 * Where a page of found threads ended. With words it is how many came before, because how well each
 * fits changes a little with everything that people write.
 */
const shownBefore = z.object({ skip: z.int().positive() });
export type ThreadCursor = z.infer<typeof shownBefore> | z.infer<typeof lastSeen>;
export const findThreadsTool = {
  input: z.object({
    words: searchInput.shape.query.optional(),
    agentId: z.uuid().optional(),
    status: threadStatus.optional(),
    place: threadPlace.optional(),
    before: z.union([shownBefore, lastSeen]).optional(),
  }),
  output: z.object({
    threads: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        agent: z.object({ id: z.string(), name: z.string() }),
        status: threadStatus,
        place: threadPlace,
        lastActivity: z.string(),
        /** The agent whose task it is. */
        handedOverBy: z.string().optional(),
        /** Says who wrote it when it was copied. */
        found: z
          .object({ position: z.int(), text: z.string(), by: z.string().optional(), history })
          .optional(),
      }),
    ),
    next: z.union([shownBefore, lastSeen]).optional(),
  }),
};
export const readThreadTool = {
  input: z.object({
    threadId,
    before: z.int().positive().max(MAX_POSITION).optional(),
    from: z
      .int()
      .min(0)
      .max(MAX_POSITION - 1)
      .optional(),
  }),
  output: z.object({
    thread: threadName,
    status: threadStatus,
    place: threadPlace,
    messages: z.array(
      z.object({ position: z.int(), by: z.string(), at: z.string(), text: z.string(), history }),
    ),
    more: z.string().optional(),
  }),
};
const message = z.string().trim().min(1);
export const messageThreadTool = {
  input: z.object({
    threadId,
    text: message,
    wake: z.boolean(),
    files: handedOver,
  }),
};
export const startThreadTool = {
  input: z.object({ agentId: z.uuid().optional(), text: message }),
};
/** What both of them answer when they did something. Otherwise it is a sentence. */
export const changedThread = z.object({ thread: threadName, text: z.string() });
export type ChangedThread = z.infer<typeof changedThread>;

/** What `organize_thread` gives back, and whether that changed the thread. */
export const organized = z.object({ text: z.string(), isDone: z.boolean() });
export type Organized = z.infer<typeof organized>;

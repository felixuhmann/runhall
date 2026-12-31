import { z } from "zod";
import { devicePlatform } from "../devices/pairing.ts";
import { namedAgent } from "../names.ts";
import { readerNames } from "../pages/page.ts";
import { id, instant, words } from "../primitives.ts";
import { routineRef } from "../routines/ref.ts";
import { position } from "./run.ts";
import { connectedChange, macChange } from "./step.ts";

const allowance = z.enum(["once", "thread", "routine", "always"]);
/**
 * Something an agent waits for a person with. What it asks or wants to do is `requestContent`, which
 * never changes. The first decision counts, and everyone sees whose it was.
 */
export const requestCard = z.object({
  id,
  kind: z.enum(["question", "approval", "takeover"]),
  /** The thread whose agent asked. */
  conversationId: id,
  /**
   * That thread and those it works for, as far as the caller can open them. In each, the card stands
   * under the step that asked or handed over the work.
   */
  threads: z.array(z.object({ conversationId: id, step: position })),
  agent: namedAgent,
  /** How the settings of the agent call what it wants to do. */
  tool: z.string(),
  title: z.string(),
  /** The person the agent wants to hear from. Anyone in the thread can answer. */
  asked: z.string().nullable(),
  since: instant,
  /** `expired` once the next run of its routine came first, or the routine ended. */
  state: z.enum(["open", "answered", "allowed", "declined", "closed", "expired"]),
  /**
   * A person, or for a question the agent that handed over the work. Null while it is open, and when
   * nobody decided before a message, Stop or a routine closed it.
   */
  by: z.object({ id, name: z.string() }).nullable(),
  at: instant.nullable(),
  answers: z.array(z.string()).nullable(),
  allowance: allowance.nullable(),
  /** Whether what someone allowed for the thread, the routine or always still holds. */
  isStillAllowed: z.boolean(),
  /**
   * The routine that this work is for, as long as the caller can see it. Someone can allow the tool for
   * it, also on a card that expired. Null for a card with nothing to allow any more.
   */
  routine: routineRef.nullable(),
  connected: connectedChange.shape.status.nullable(),
  /**
   * For a call on the computer of the person: what became of it. `waiting` until the model has made
   * the allowed call again, and `running` from then on.
   */
  mac: macChange.shape.status.or(z.enum(["waiting", "running"])).nullable(),
  /** Whether the caller can allow it always, which needs the right to use the agent. */
  canAllowAlways: z.boolean(),
  /**
   * Whether it can be allowed only once, because it shows others something from an Only me thread or
   * acts on the computer of the person.
   */
  asksEachTime: z.boolean(),
  /** Whether a public agent asks, so that Always holds for everyone. */
  isPublic: z.boolean(),
  reason: z.string().nullable(),
  /** What the agent got back from the allowed call, and whether that changed anything. */
  result: z.string().nullable(),
  isDone: z.boolean().nullable(),
});
export type RequestCard = z.infer<typeof requestCard>;

/** The names of the people and roles that can read a page, or null for everyone. */
const askedQuestion = z.object({ question: z.string(), choices: z.array(z.string()) });
const shownFields = z.array(z.object({ name: z.string(), value: z.string() }));
/** Each `new` takes the place of its `old`. An empty `old` adds to the end. */
const shownEdits = z.array(z.object({ old: z.string(), new: z.string() }));
/** Everything the call will do, whole and in words for people. */
export const requestContent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("takeover") }),
  z.object({ kind: z.literal("questions"), questions: z.array(askedQuestion) }),
  z.object({
    kind: z.literal("edits"),
    page: z.object({ id, title: z.string() }),
    edits: shownEdits,
    readers: readerNames,
  }),
  z.object({
    kind: z.literal("page"),
    title: z.string(),
    body: z.string(),
    /** The title of the page it goes below. */
    parent: z.string().nullable(),
    readers: readerNames,
  }),
  z.object({
    kind: z.literal("connected"),
    account: z.string(),
    label: z.string(),
    fields: z.array(z.object({ name: z.string(), value: z.string(), isText: z.boolean() })),
  }),
  z.object({
    kind: z.literal("fields"),
    fields: shownFields,
  }),
  /** Passages of something other than a page. The fields say what else changes. */
  z.object({
    kind: z.literal("changes"),
    fields: shownFields,
    /** The text that the passages are in. */
    text: z.string(),
    edits: shownEdits,
    /** The skills it names. Another one can have the same name by the time it runs. */
    skillIds: z.array(id),
  }),
  /** Runs on the computer of the agent, exactly as it stands here. */
  z.object({ kind: z.literal("command"), command: z.string() }),
  /**
   * Acts on the computer of the person. Keys and passwords are masked before they leave it, and so
   * is everything after its first 8 KB.
   */
  z.object({
    kind: z.literal("mac"),
    platform: devicePlatform,
    /** Where it runs. */
    folder: z.string(),
    /** Whether it names a file or folder with a whole path, which can be anywhere. */
    hasPath: z.boolean(),
    /** One for each file that a patch changes. Every other call has one. */
    parts: z.array(z.object({ fields: shownFields, edits: shownEdits })),
    isMasked: z.boolean(),
    isCut: z.boolean(),
  }),
]);
export type RequestContent = z.infer<typeof requestContent>;

const allow = z.literal("allow");
/** One answer for each question, in their order. A card takes one kind of decision. */
export const decideInput = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("answer"),
    answers: z.array(words("Answer every question.")).min(1).max(4),
  }),
  z.discriminatedUnion("allowance", [
    z.object({ decision: allow, allowance: allowance.exclude(["thread"]) }),
    /** Holds in this thread and in the tasks below it. */
    z.object({ decision: allow, allowance: allowance.extract(["thread"]), conversationId: id }),
  ]),
  z.object({ decision: z.literal("decline"), reason: words("Enter a reason.").nullable() }),
]);
export type DecideInput = z.infer<typeof decideInput>;

export type Allowance = z.infer<typeof allowance>;

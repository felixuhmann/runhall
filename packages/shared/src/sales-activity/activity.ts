import { z } from "zod";
import { lostReason } from "../deals/closing.ts";
import { comment, label } from "../issues/issue.ts";
import { id } from "../primitives.ts";
import { fieldActivity } from "../sales-fields/field.ts";
import {
  aboutSales,
  activityLine as line,
  customerName,
  day,
  projectName,
  words,
  workPerson,
  workThread,
} from "../threads/conversation.ts";

export const activityTarget = aboutSales.pick({ kind: true, id: true });
export type ActivityTarget = z.infer<typeof activityTarget>;

export const loggedKind = z.enum(["call", "meeting", "email"]);
export type LoggedKind = z.infer<typeof loggedKind>;
export const loggedKindName: Record<LoggedKind, string> = {
  call: "Call",
  meeting: "Meeting",
  email: "Email",
};
/** The newest call, meeting or email. A comment is none. */
export const lastContact = z.object({ kind: loggedKind, day });
export type LastContact = z.infer<typeof lastContact>;

const contactIds = z.array(id).overwrite((ids) => [...new Set(ids)]);
const logged = { day, contactIds, body: words("Write what it was about.") };
const commentText = words("Write a comment.");
/** Mail programs show it with and without its brackets. */
const messageId = z
  .string()
  .trim()
  .transform((given) => given.replace(/^<(.*)>$/u, "$1"))
  .pipe(z.string().min(1).max(998).regex(/^\S+$/u, "A Message-ID has no spaces."));
/** The client picks the ID, so that repeating the request makes no second one. */
export const logActivityInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("comment"),
    id,
    about: activityTarget,
    parentId: id.nullable(),
    body: commentText,
  }),
  z.object({ kind: z.enum(["call", "meeting"]), id, about: activityTarget, ...logged }),
  z.object({
    kind: z.literal("email"),
    id,
    about: activityTarget,
    ...logged,
    messageId: messageId.nullable(),
  }),
]);
export type LogActivityInput = z.infer<typeof logActivityInput>;
export const changeActivityInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("comment"), body: commentText }),
  z.object({ kind: z.literal("logged"), ...logged }),
]);
export type ChangeActivityInput = z.infer<typeof changeActivityInput>;
export const followSalesInput = z.object({ about: activityTarget, following: z.boolean() });
export type FollowSalesInput = z.infer<typeof followSalesInput>;
/** `through` is the newest news that the caller saw. Anything after it stays news. */
export const readSalesInput = z.object({
  about: activityTarget,
  through: z.int().min(0).max(2_147_483_647),
});
export type ReadSalesInput = z.infer<typeof readSalesInput>;

/** What someone wrote, and where. */
export const loggedActivity = z.object({ id, about: aboutSales });
export type LoggedActivity = z.infer<typeof loggedActivity>;

/** A deleted one is only here while it has replies. They are the oldest first. */
const commentLine = comment.extend({ kind: z.literal("comment"), replies: z.array(comment) });
export const loggedLine = comment.extend({
  kind: z.literal("logged"),
  what: loggedKind,
  /** When it took place. `at` is when someone wrote it down. */
  day,
  /** Whoever took part, by name, without those who were deleted. */
  contacts: z.array(customerName),
});
export type LoggedLine = z.infer<typeof loggedLine>;
export const writtenLines = [commentLine, loggedLine] as const;
export type WrittenLine = z.infer<typeof commentLine> | LoggedLine;

/** What a company and a deal say about their news and the work on them. */
export const followed = {
  /** Those that the caller can open. The latest activity first. */
  threads: z.array(workThread),
  /** The number of the newest news. */
  news: z.int(),
  following: z.boolean(),
  /** Up to which of them the caller has seen. Null for someone for whom nothing was news. */
  seen: z.int().nullable(),
};

export const dealSource = z.enum([
  "referral",
  "existing_customer",
  "inbound",
  "outreach",
  "event",
  "other",
]);
export type DealSource = z.infer<typeof dealSource>;
export const dealSourceName: Record<DealSource, string> = {
  referral: "Referral",
  existing_customer: "Existing customer",
  inbound: "Inbound",
  outreach: "Outreach",
  event: "Event",
  other: "Other",
};

/** Null once the other one was deleted. Its name is that of today. */
const named = customerName.extend({ name: z.string().nullable() });
const both = { from: named.nullable(), to: named.nullable() };
const person = { from: workPerson.nullable(), to: workPerson.nullable() };
const days = { from: day.nullable(), to: day.nullable() };
const amounts = { from: z.int().nullable(), to: z.int().nullable() };
const dealActivity = z.discriminatedUnion("kind", [
  line.extend({ kind: z.literal("created") }),
  /** Made or filled from this file. */
  line.extend({ kind: z.literal("imported"), file: z.string() }),
  line.extend({ kind: z.literal("name"), from: z.string(), to: z.string() }),
  /** Without the text, which can be long. */
  line.extend({ kind: z.literal("description") }),
  line.extend({ kind: z.literal("company"), ...both }),
  /** With the names they had then. */
  line.extend({ kind: z.literal("stage"), from: z.string(), to: z.string() }),
  line.extend({ kind: z.literal("owner"), ...person }),
  /** `who` owned it and left the workspace. */
  line.extend({ kind: z.literal("owner_left"), who: workPerson }),
  line.extend({ kind: z.literal("once"), ...amounts }),
  line.extend({ kind: z.literal("monthly"), ...amounts }),
  line.extend({ kind: z.literal("closesOn"), ...days }),
  line.extend({ kind: z.literal("startsOn"), ...days }),
  line.extend({ kind: z.literal("endsOn"), ...days }),
  /** With what it was worth then and the name that the project had. */
  line.extend({
    kind: z.literal("won"),
    on: day,
    once: z.int().nullable(),
    monthly: z.int().nullable(),
    startsOn: day.nullable(),
    endsOn: day.nullable(),
    project: projectName.nullable(),
  }),
  line.extend({
    kind: z.literal("lost"),
    on: day,
    once: z.int().nullable(),
    monthly: z.int().nullable(),
    reason: lostReason,
    note: z.string().nullable(),
  }),
  line.extend({ kind: z.literal("reopened") }),
  /** With the names they had then. */
  line.extend({
    kind: z.literal("project"),
    from: projectName.nullable(),
    to: projectName.nullable(),
  }),
  /** Someone started the deal that renews it, with the name it had then. */
  line.extend({ kind: z.literal("renewal"), deal: customerName }),
  line.extend({ kind: z.literal("willRenew"), to: z.boolean() }),
  line.extend({
    kind: z.literal("source"),
    from: dealSource.nullable(),
    to: dealSource.nullable(),
  }),
  line.extend({ kind: z.literal("sentBy"), ...both }),
  line.extend({ kind: z.literal("mainContact"), ...both }),
  line.extend({ kind: z.literal("contact"), contact: named, added: z.boolean() }),
  /** With the name it had then. */
  line.extend({ kind: z.literal("label"), label, added: z.boolean() }),
  fieldActivity,
  line.extend({ kind: z.literal("trashed") }),
  line.extend({ kind: z.literal("restored") }),
]);
export type DealActivity = z.infer<typeof dealActivity>;
/** What happened to a deal, and what was written about it. */
export const dealLine = z.discriminatedUnion("kind", [...dealActivity.options, ...writtenLines]);
export type DealLine = z.infer<typeof dealLine>;

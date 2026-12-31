import { z } from "zod";
import { id } from "../primitives.ts";
import { customerName, day, oneLine, projectName, relationship } from "../threads/conversation.ts";

/** Won and lost are the two ends of a deal. It keeps the stage that it had. */
export const dealState = z.enum(["open", "won", "lost"]);
export type DealState = z.infer<typeof dealState>;
export const dealStateName: Record<DealState, string> = { open: "Open", won: "Won", lost: "Lost" };

export const lostReason = z.enum([
  "price",
  "timing",
  "competitor",
  "no_need",
  "no_answer",
  "other",
]);
export type LostReason = z.infer<typeof lostReason>;
export const lostReasonName: Record<LostReason, string> = {
  price: "Too expensive",
  timing: "Bad timing",
  competitor: "Chose someone else",
  no_need: "No need",
  no_answer: "No answer",
  other: "Other",
};

/** In hundredths of the currency. Nothing is null and never 0. */
export const amount = z
  .int()
  .min(1, "Enter an amount above 0, or none.")
  .max(100_000_000_000, "Enter a billion or less.")
  .nullable();
export const runsWell = ({
  startsOn,
  endsOn,
}: {
  startsOn: string | null;
  endsOn: string | null;
}) => startsOn === null || endsOn === null || startsOn <= endsOn;

/** `withLinks` takes the pages and web addresses of the deal along. */
const projectOfDeal = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("new"),
    /** The client picks it, as that of every project. */
    id,
    name: oneLine("Enter a name for the project."),
    leadId: id.nullable(),
    targetOn: day.nullable(),
    /** Whether its home page begins with the description of the deal. */
    withDescription: z.boolean(),
    withLinks: z.boolean(),
  }),
  z.object({ kind: z.literal("known"), id, withLinks: z.boolean() }),
  z.object({ kind: z.literal("none") }),
]);
/** The open follow-ups that change. The others stay as they are. */
const followUps = <Then extends z.ZodType>(then: Then) =>
  z.array(z.object({ number: z.int(), then }));
/**
 * The client picks the ID, so that repeating the request closes nothing twice. The day is that of
 * the answer, and never one to come.
 */
export const closeDealInput = z.discriminatedUnion("to", [
  z
    .object({
      to: z.literal("won"),
      id,
      on: day,
      once: amount,
      monthly: amount,
      startsOn: day.nullable(),
      endsOn: day.nullable(),
      /** What the deal has afterwards. */
      project: projectOfDeal,
      followUps: followUps(z.enum(["done", "move"])),
      /** Its company becomes a customer and was this until then. Null leaves it as it is. */
      customerFrom: relationship.nullable(),
      /** What the deal had when the person looked, because all of it is written over. */
      saw: z.object({
        once: z.int().nullable(),
        monthly: z.int().nullable(),
        startsOn: day.nullable(),
        endsOn: day.nullable(),
        projectId: id.nullable(),
      }),
    })
    .refine(runsWell, { path: ["endsOn"], error: "It cannot end before it starts." })
    .refine(
      ({ project, followUps: chosen }) =>
        project.kind !== "none" || chosen.every(({ then }) => then !== "move"),
      { path: ["followUps"], error: "Without a project, no follow-up can move there." },
    ),
  z.object({
    to: z.literal("lost"),
    id,
    on: day,
    reason: lostReason,
    note: oneLine("Enter a note.").nullable(),
    followUps: followUps(z.literal("cancel")),
  }),
  z.object({ to: z.literal("open"), id }),
]);
export type CloseDealInput = z.infer<typeof closeDealInput>;
export type Winning = Extract<CloseDealInput, { to: "won" }>;
/** What winning writes over, as a deal has it. */
export const sawOf = ({
  once,
  monthly,
  startsOn,
  endsOn,
  project,
}: Omit<Winning["saw"], "projectId"> & { project: { id: string } | null }): Winning["saw"] => ({
  once,
  monthly,
  startsOn,
  endsOn,
  projectId: project?.id ?? null,
});
export type Losing = Extract<CloseDealInput, { to: "lost" }>;

/** The client picks the ID of the new deal. */
export const startRenewalInput = z.object({ id });
export type StartRenewalInput = z.infer<typeof startRenewalInput>;

/** What a deal says about its end and what came of it. */
export const closing = {
  state: dealState,
  /** The day on which it was won or lost. */
  closedOn: day.nullable(),
  lostReason: lostReason.nullable(),
  lostNote: z.string().nullable(),
  /** What was sold runs from this day to that one. */
  startsOn: day.nullable(),
  endsOn: day.nullable(),
  /** Null also while it is in Trash. */
  project: projectName.nullable(),
  /** The deal that this one carries on. */
  renews: customerName.nullable(),
  /** The deal that carries this one on. Null for both also while that is in Trash. */
  renewal: customerName.extend({ state: dealState, stage: z.string() }).nullable(),
  /** False once someone said that nobody will renew it. */
  willRenew: z.boolean(),
  /** The day on which someone added it. */
  addedOn: day,
};
/** A deal behind a project. */
export const projectDeal = customerName.extend({
  state: dealState,
  once: z.int().nullable(),
  monthly: z.int().nullable(),
});
export type ProjectDeal = z.infer<typeof projectDeal>;

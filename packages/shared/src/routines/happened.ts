import { z } from "zod";

/** What can start a routine. An issue moves when its status changes, and a deal when its stage does. */
export const routineEvent = z.enum([
  "deal_added",
  "deal_moved",
  "deal_won",
  "deal_lost",
  "issue_added",
  "issue_moved",
  "issue_labeled",
  "comment_added",
  "contact_added",
]);

export type RoutineEvent = z.infer<typeof routineEvent>;

const named = { id: z.uuid(), name: z.string() };
/**
 * What happened, with the names of then. `from` and `to` are the stage or the status, and `to` is also
 * the label that an issue got. `text` is the comment. Each is null where there is none.
 */
export const happened = z.object({
  event: routineEvent,
  at: z.iso.datetime(),
  by: z.string(),
  subject: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("deal"), ...named }),
    z.object({ kind: z.literal("company"), ...named }),
    z.object({ kind: z.literal("contact"), ...named }),
    z.object({ kind: z.literal("issue"), key: z.string(), title: z.string() }),
  ]),
  from: z.string().nullable(),
  to: z.string().nullable(),
  text: z.string().nullable(),
});
export type Happened = z.infer<typeof happened>;

/** Such as Jay moved the deal Harbor from Lead to Negotiation. */
export function happenedInWords({ event, by, subject, from, to }: Happened): string {
  const what =
    subject.kind === "issue"
      ? `${subject.key} ${subject.title}`
      : `the ${subject.kind} ${subject.name}`;
  switch (event) {
    case "deal_added":
    case "issue_added":
    case "contact_added":
      return `${by} added ${what}`;
    case "deal_moved":
    case "issue_moved":
      return `${by} moved ${what} from ${from ?? ""} to ${to ?? ""}`;
    case "deal_won":
      return `${by} won ${what}`;
    case "deal_lost":
      return `${by} lost ${what}`;
    case "issue_labeled":
      return `${by} put the label ${to ?? ""} on ${what}`;
    case "comment_added":
      return `${by} commented on ${what}`;
  }
}

import { z } from "zod";
import { customerName } from "../threads/conversation.ts";

/** A property of two companies or contacts that become one, in words. Null is empty. */
const mergeProperty = z.object({
  key: z.string(),
  label: z.string(),
  stays: z.string().nullable(),
  other: z.string().nullable(),
});
export type MergeProperty = z.infer<typeof mergeProperty>;
/** Where only one of the two has something, that counts, and nobody chooses. */
export const isToChoose = (
  it: MergeProperty,
): it is MergeProperty & { stays: string; other: string } =>
  it.stays !== null && it.other !== null && it.stays !== it.other;

export const mergePreview = z.object({
  stays: customerName,
  other: customerName,
  properties: z.array(mergeProperty),
  /** What of the other one goes to the one that stays. */
  moves: z.object({
    contacts: z.int(),
    deals: z.int(),
    projects: z.int(),
    issues: z.int(),
    /** Calls, meetings, emails and comments. */
    activity: z.int(),
  }),
  /** Agents that work on both. Each keeps the thread of the one that stays, and the other becomes an ordinary one. */
  agents: z.array(z.string()),
  /** Changes with the properties. */
  state: z.string(),
});
export type MergePreview = z.infer<typeof mergePreview>;

/** Such as “2 contacts” and “1 deal”. */
export const movesInWords = ({ moves }: Pick<MergePreview, "moves">): Array<string> =>
  (
    [
      [moves.contacts, "contact", "contacts"],
      [moves.deals, "deal", "deals"],
      [moves.projects, "project", "projects"],
      [moves.issues, "issue", "issues"],
      [moves.activity, "entry in the activity", "entries in the activity"],
    ] as const
  ).flatMap(([count, one, many]) =>
    count === 0 ? [] : [`${count.toLocaleString("en")} ${count === 1 ? one : many}`],
  );

export const mergeInput = z.object({
  /** Keys of properties for which the value of the other one counts. */
  take: z.array(z.string()),
  /** That of the preview which the person saw. */
  state: z.string(),
});
export type MergeInput = z.infer<typeof mergeInput>;

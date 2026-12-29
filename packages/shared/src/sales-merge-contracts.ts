import { z } from "zod";
import { customerName } from "./contracts.ts";

/** A property of two companies or contacts that become one, in words. Null is empty. */
export const mergeProperty = z.object({
  key: z.string(),
  label: z.string(),
  stays: z.string().nullable(),
  other: z.string().nullable(),
});
export type MergeProperty = z.infer<typeof mergeProperty>;
/** Where only one of the two has something, that is what counts. */
export const isToChoose = ({ stays, other }: MergeProperty) =>
  stays !== null && other !== null && stays !== other;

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

export const mergeInput = z.object({
  /** Keys of properties for which the value of the other one counts. */
  take: z.array(z.string()),
  /** That of the preview which the person saw. */
  state: z.string(),
});
export type MergeInput = z.infer<typeof mergeInput>;

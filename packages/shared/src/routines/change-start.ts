import { z } from "zod";

/** Minutes from one start by time to the next, and from one look at a tool to the next. */
export const LEAST_MINUTES = 15;
export const DAY_MINUTES = 24 * 60;
/** Of the input as JSON, in characters. */
const INPUT_LENGTH = 4000;

/**
 * Starts a routine when a tool that only reads shows something new. Runhall looks with it every so many
 * minutes, without a model.
 */
export const changeStart = z.strictObject({
  on: z.literal("change"),
  /** As its agent calls it. */
  tool: z.string().min(1, "Choose what to look at.").max(100),
  /** As people know it, such as Mail · search_emails. */
  name: z.string().min(1),
  input: z
    .record(z.string(), z.json())
    .refine((input) => JSON.stringify(input).length <= INPUT_LENGTH, "The input is too long."),
  every: z
    .int()
    .min(LEAST_MINUTES, `Leave at least ${LEAST_MINUTES} minutes between two looks.`)
    .max(DAY_MINUTES, "Look at least once a day."),
});
export type ChangeStart = z.infer<typeof changeStart>;

/** One thing that a tool is asked, as a form shows it. */
const askedField = z.object({
  /** As the tool calls it. */
  name: z.string(),
  title: z.string(),
  about: z.string(),
  kind: z.enum(["text", "number", "flag", "choice"]),
  /** Only for a choice. */
  choices: z.array(z.string()),
  isRequired: z.boolean(),
});
export type AskedField = z.infer<typeof askedField>;
/** A connected tool that a routine of this agent can look with. */
export const watchableTool = changeStart
  .pick({ tool: true, name: true })
  .extend({ fields: z.array(askedField) });
export type WatchableTool = z.infer<typeof watchableTool>;

/** Such as every day, every hour or every 15 minutes. */
export function everyInWords(minutes: number): string {
  if (minutes === DAY_MINUTES) {
    return "every day";
  }
  if (minutes === 60) {
    return "every hour";
  }
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `every ${hours} hours` : `every ${minutes} minutes`;
}

/** Such as When Mail · search_emails shows something new, every 15 minutes. */
export const changeInWords = ({ name, every }: ChangeStart) =>
  `When ${name} shows something new, ${everyInWords(every)}`;

/** What the tool is asked, such as query: is:unread. Empty when it is asked nothing. */
export const inputInWords = ({ input }: Pick<ChangeStart, "input">) =>
  Object.entries(input)
    .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join(", ");

/** How many things were new for a run. */
export const newsInWords = (count: number) =>
  count === 1 ? "1 thing is new" : `${count} things are new`;

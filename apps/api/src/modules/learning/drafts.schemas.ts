import { z } from "zod";

const words = z.string().trim();
const text = words.min(1);

export const draftInput = z.object({
  name: text.describe("Two to five words in small letters with hyphens, such as send-order."),
  description: text.describe(
    "One or two sentences: what the skill does, and when an agent should use it.",
  ),
  inputs: z
    .array(z.object({ name: text, example: words.describe("The recorded value, or empty.") }))
    .describe("What differs each time. Empty when nothing does."),
  steps: z
    .array(
      z.object({
        do: text.describe("What to do, in one or two sentences."),
        person: z.boolean().describe("Whether a person has to take over the browser for this."),
      }),
    )
    .min(1),
  worked: text.describe("How to tell that the task worked."),
  openPoints: z.array(text).describe("What the recording leaves open. Often empty."),
  question: words
    .nullable()
    .describe("One question to the person who showed the task, or null. Null after an answer."),
});

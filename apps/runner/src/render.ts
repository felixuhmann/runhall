import type { TurnBegin, TurnResult } from "@company/shared";
import { z } from "zod";
import type { Input } from "./harness.ts";

const output = z.union([
  z.object({ type: z.enum(["text", "error-text"]), value: z.string() }),
  z.object({ type: z.enum(["json", "error-json"]), value: z.json() }),
  z.object({
    type: z.literal("content"),
    value: z.array(z.union([z.object({ type: z.literal("text"), text: z.string() }), z.json()])),
  }),
  z.json(),
]);

/** What a tool of Runhall answered, as text. */
export function outputText(given: Extract<TurnResult, { output: unknown }>["output"]): string {
  const found = output.parse(given);
  const value =
    typeof found === "object" && found !== null && "value" in found ? found.value : found;
  if (typeof value === "string") {
    return value;
  }
  return Array.isArray(value) &&
    value.every(
      (it): it is { type: "text"; text: string } =>
        typeof it === "object" && it !== null && "text" in it && typeof it.text === "string",
    )
    ? value.map(({ text }) => text).join("\n")
    : JSON.stringify(value);
}

const part = z.union([
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("tool-call"), toolName: z.string(), input: z.json() }),
  z.object({ type: z.literal("tool-result"), toolName: z.string(), output: z.json() }),
  // Thoughts of another model, and files that this one gets as a link in the text.
  z.object({ type: z.enum(["reasoning", "file"]) }),
]);
const message = z.object({ role: z.enum(["user", "assistant", "tool"]), content: z.array(part) });

const textOf = ({ role, content }: z.infer<typeof message>) =>
  content
    .flatMap((it) => {
      switch (it.type) {
        case "text":
          return [it.text];
        case "tool-call":
          return [`[You called ${it.toolName} with ${JSON.stringify(it.input)}]`];
        case "tool-result":
          return [`[${it.toolName} answered:]\n${outputText(it.output)}`];
        default:
          return [];
      }
    })
    .join(role === "user" ? "\n" : "\n\n");

const authors = { user: "Message", assistant: "You", tool: "Results" } as const;

/**
 * The messages of a thread as the one message that begins a turn. Everything up to the last answer is
 * history, which a session that goes on does not get.
 */
export function asText(prompt: TurnBegin["prompt"]): string {
  const messages = prompt.map((it) => message.parse(it));
  const start = messages.findLastIndex(({ role }) => role !== "user") + 1;
  const news = messages.slice(start).map(textOf).join("\n\n");
  if (start === 0) {
    return news;
  }
  const history = messages
    .slice(0, start)
    .map((it) => `## ${authors[it.role]}\n\n${textOf(it)}`)
    .join("\n\n");
  return `Here is what happened in this thread so far. It is history that you go on from. Do not repeat it.

<history>
${history}
</history>

${news || "Go on with your work where the history ends."}`;
}

/** An input as text and pictures, in the words of a harness. */
export const inputParts = <Part>(
  input: Input,
  { text, picture }: { text: (text: string) => Part; picture: (jpeg: string) => Part },
): Array<Part> => {
  if ("text" in input) {
    return [text(input.text)];
  }
  const { about, jpeg } = input.picture;
  return [text(about), ...(jpeg === null ? [] : [picture(jpeg)])];
};

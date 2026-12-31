import { z } from "zod";
import { id } from "./primitives.ts";
import { oneLine } from "./threads/conversation.ts";

/** As a browser writes the address, or null when it is none of the web. */
export function webAddress(text: string): string | null {
  const url = URL.canParse(text) ? new URL(text) : null;
  return url?.protocol === "https:" || url?.protocol === "http:" ? url.href : null;
}
export const webUrl = z
  .string()
  .trim()
  .overwrite((text) => webAddress(text) ?? "")
  .min(1, "Enter an address that starts with https://.")
  .max(2000, "Use 2,000 characters or fewer.");
/** What someone links to a project, an objective or a company. */
export const linkTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page"), pageId: id }),
  z.object({ kind: z.literal("web"), url: webUrl, title: oneLine("Enter a title.") }),
]);
export type LinkTarget = z.infer<typeof linkTarget>;

export const workLink = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page"), id, pageId: id, title: z.string() }),
  z.object({ kind: z.literal("web"), id, url: z.string(), title: z.string() }),
]);
export type WorkLink = z.infer<typeof workLink>;

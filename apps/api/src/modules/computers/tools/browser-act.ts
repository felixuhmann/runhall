import { page, pageAction } from "@company/computer";
import { z } from "zod";
import { outside } from "../../tools/tool.ts";
import type { Call } from "../../tools/tool.ts";
import { visitPage } from "../browser.service.ts";
import { fieldsOf, siteOf } from "../browser.text.ts";
import { onComputer } from "../host.service.ts";

const input = z
  .object({
    action: z.enum(["click", "fill", "select", "press", "hover"]),
    ref: z
      .string()
      .regex(/^\w{1,30}$/u)
      .optional(),
    text: z.string().max(100_000).optional(),
  })
  .refine(
    ({ action, ref, text }) =>
      (action === "press" || !!ref) &&
      (action === "press"
        ? !!text && text.length <= 50
        : (action === "fill" || action === "select") === (text !== undefined)),
    "Give a reference and, for fill, select or press, the text or key.",
  );

const titles = {
  click: "Click",
  fill: "Fill",
  select: "Select an option in",
  hover: "Move the pointer over",
  press: "Press a key in",
};

async function cardOf({ records, job }: Call, { action, ref, text }: z.infer<typeof input>) {
  const found = page.safeParse(
    await records.events.browserPage(job.conversationId, ref ?? null),
  ).data;
  if (!found) {
    return "Read this page again before acting on it.";
  }
  const line =
    ref === undefined
      ? undefined
      : found.text.split("\n").find((it) => it.includes("[ref=" + ref + "]"));
  if (ref && !line) {
    return "Read this page again before acting on it.";
  }
  const label = line
    ?.split("[ref=")[0]
    ?.trim()
    .replace(/^- \w+ "(.*?)"(?: \[[^\]]*\])*$/u, "$1")
    .replace(/^- /u, "");
  return {
    title:
      "On " +
      siteOf(found.url) +
      ": " +
      titles[action].toLowerCase() +
      " " +
      (label ? "“" + label.slice(0, 100) + "”" : "the page"),
    content: fieldsOf({
      Page: found.url,
      ...(line && { Element: line.trim() }),
      ...(text !== undefined && { [action === "press" ? "Key" : "Text"]: text }),
    }),
  };
}

export const browserAct = outside({
  offered: onComputer,
  setting: { title: "Use websites", about: "Clicks, fills fields and presses keys on websites." },
  description:
    "Acts on a ref from this page and reads it again. Supply text for fill and select. For press give the key in text, for example Enter, and leave out ref to use the focused field.",
  input,
  card: cardOf,
  run: (context, { action, ref, text }) => {
    const { approved } = context;
    const expect =
      approved?.kind === "fields"
        ? approved.fields.find(({ name }) => name === "Element")?.value
        : null;
    return visitPage(
      context,
      pageAction.parse(
        action === "press"
          ? { action, ref: ref ?? null, key: text, expect: ref ? expect : null }
          : { action, ref, text, expect },
      ),
    );
  },
});

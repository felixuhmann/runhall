import { flushFieldsOf } from "../page/calls.ts";
import { record } from "../takeover/recording.ts";
import { ID, startBrowser } from "./browser.ts";
import { focusedPage } from "./focus.ts";
import { hideFields } from "./page-text.ts";
import { within } from "./within.ts";

async function visiblePage() {
  const open = await within(startBrowser(), null);
  return focusedPage(open?.context.pages() ?? []);
}

/** What the page in view says, without what is typed into its secret fields. */
export async function readVisiblePage() {
  const page = await visiblePage();
  if (!page || page.url() === "about:blank") {
    return null;
  }
  const read = async () => hideFields(page, await page.ariaSnapshot({ mode: "ai" }));
  const text = await within(read(), null);
  return text?.replaceAll(/ \[(?:ref=\w+|cursor=\w+)\]/gu, "") ?? null;
}

/** Records the address in view, where a demonstration begins. */
export async function recordVisiblePage() {
  const page = await visiblePage();
  if (page && page.url() !== "about:blank") {
    record(page.url(), { kind: "navigate" });
  }
}

/** Collects what is still in the fields, and what the pages have reported so far. */
export async function flushFields() {
  const open = await within(startBrowser(), null);
  const frames = open?.context.pages().flatMap((page) => page.frames()) ?? [];
  await Promise.all(frames.map((frame) => within(frame.evaluate(flushFieldsOf, ID), null)));
}

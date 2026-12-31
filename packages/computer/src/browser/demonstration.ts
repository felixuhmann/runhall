import type { Page } from "playwright-core";
import { flushFieldsOf } from "../page/calls.ts";
import { record } from "../takeover/recording.ts";
import { ID, startBrowser } from "./browser.ts";
import { askForFocus } from "./focus.ts";
import { hideFields } from "./page-text.ts";
import { isTabOf } from "./tabs.ts";
import { within } from "./within.ts";

async function askPages() {
  const open = await within(startBrowser(), null);
  return askForFocus(open?.context.pages() ?? []);
}

/** What the page in view says, without what is typed into its secret fields. */
export async function readVisiblePage() {
  const { focused: page } = await askPages();
  if (!page || page.url() === "about:blank") {
    return null;
  }
  const read = async () => hideFields(page, await page.ariaSnapshot({ mode: "ai" }));
  const text = await within(read(), null);
  return text?.replaceAll(/ \[(?:ref=\w+|cursor=\w+)\]/gu, "") ?? null;
}

/**
 * The page where a demonstration begins. A takeover brings the tab of its thread to the front, so that
 * one counts when it alone is too busy to say so. With another busy page, such as the one that opened
 * it, nobody knows which is in front, and no address is better than one that the person did not see.
 */
export async function findFirstPage(thread: string) {
  const { focused, silent } = await askPages();
  return (
    focused ?? (silent.length === 1 ? silent.find((page) => isTabOf(page, thread)) : undefined)
  );
}

export function recordAddress(page: Page) {
  if (page.url() !== "about:blank") {
    record(page.url(), { kind: "navigate" });
  }
}

/** Collects what is still in the fields, and what the pages have reported so far. */
export async function flushFields(milliseconds: number) {
  const open = await within(startBrowser(), null);
  const frames = open?.context.pages().flatMap((page) => page.frames()) ?? [];
  await Promise.all(
    frames.map((frame) => within(frame.evaluate(flushFieldsOf, ID), null, milliseconds)),
  );
}

import { randomBytes } from "node:crypto";
import type { Locator, Page } from "playwright-core";
import type { ComputerPage } from "../contract.ts";
import { askWasPassword } from "../page/calls.ts";
import { hidePasswords } from "../takeover/passwords.ts";
import { ID } from "./browser.ts";
import { downloadNotes } from "./downloads.ts";
import type { Tab } from "./tabs.ts";

const PAGE_LIMIT = 16_000;

/** Compare approvals with exactly what the agent and the card saw, even on a later page of text. */
export async function pageText(tab: Tab) {
  const snapshot = await hideFields(tab.page, await tab.page.ariaSnapshot({ mode: "ai" }));
  // Playwright keeps references within a document. Numbering starts over on a new one.
  if (!tab.prefix) {
    tab.prefix = randomBytes(4).toString("hex") + "_";
  }
  return hidePasswords(snapshot).replaceAll(/\[ref=(\w+)\]/gu, "[ref=" + tab.prefix + "$1]");
}

export async function readPage(tab: Tab, after: number): Promise<ComputerPage> {
  const { page, notes } = tab;
  await page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => null);
  const text = await pageText(tab);
  const limit = after + PAGE_LIMIT;
  // Keep the words of an element and its reference together when they fit on a line.
  const newline = text.lastIndexOf("\n", limit - 1);
  const end = limit < text.length && newline > after ? newline + 1 : limit;
  const title = await page.title();
  tab.read = notes.length;
  return {
    url: hidePasswords(page.url()).slice(0, 4000),
    title: hidePasswords(title).slice(0, 1000),
    text: text.slice(after, end),
    next: end < text.length ? end : null,
    notes: [...notes, ...downloadNotes(notes)].slice(-20).map(hidePasswords),
  };
}

/** Playwright prints what is typed into a password field, on its line or on the lines below it. */
export async function hideFields(page: Page, text: string) {
  const lines = text.split("\n");
  const kept: Array<string> = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const [, indent = "", start = "", ref] =
      /^(\s*)(- textbox.*?\[ref=(\w+)\][^:]*):/u.exec(line) ?? [];
    if (ref && (await wasPassword(page.getByRef(ref)))) {
      kept.push(indent + start + ": (hidden)");
      while (lines[index + 1]?.startsWith(indent + " ")) {
        index += 1;
      }
    } else {
      kept.push(line);
    }
  }
  return kept.join("\n");
}

/** A field that cannot be asked any more counts as a password. */
const wasPassword = (field: Locator) =>
  field.evaluate(askWasPassword, ID, { timeout: 1000 }).catch(() => true);

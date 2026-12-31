import { setTimeout as sleep } from "node:timers/promises";
import type { Page } from "playwright-core";
import type { PageAction } from "../contract.ts";
import { isProblem, Problem } from "../problem.ts";
import { hidePasswords } from "../takeover/passwords.ts";
import { startBrowser } from "./browser.ts";
import type { Browser } from "./chromium.ts";
import { pageText, readPage } from "./page-text.ts";
import { closeTab, findTab, hasOpenTab, openTab } from "./tabs.ts";
import type { Tab } from "./tabs.ts";

/** The threads whose tab an action is using, and what ends that action. */
const working = new Map<string, () => void>();

/** Bound the whole action. Some Playwright calls, including a key and a title, have no timeout. */
async function inTab<Result>(
  thread: string,
  act: (browser: Browser, signal: AbortSignal) => Promise<Result>,
) {
  if (working.has(thread)) {
    throw new Problem("busy", "Another action is using this tab. Read again shortly.");
  }
  const controller = new AbortController();
  const expired = Promise.withResolvers<never>();
  const expire = () => {
    controller.abort();
    closeTab(thread);
    expired.reject(new Problem("failed", "The page took too long and was closed. Open it again."));
  };
  working.set(thread, expire);
  const timer = setTimeout(expire, 30_000);
  try {
    const run = startBrowser().then((browser) => {
      controller.signal.throwIfAborted();
      return act(browser, controller.signal);
    });
    return await Promise.race([run, expired.promise]);
  } catch (error) {
    if (isProblem(error)) {
      throw error;
    }
    throw new Problem("failed", "The browser could not finish. Check the page or open it again.");
  } finally {
    clearTimeout(timer);
    working.delete(thread);
  }
}

export function closePendingTabs() {
  for (const expire of working.values()) {
    expire();
  }
}

export const usePage = (thread: string, action: PageAction) =>
  inTab(thread, (browser, signal) => actInTab(thread, action, browser, signal));

async function actInTab(thread: string, action: PageAction, browser: Browser, signal: AbortSignal) {
  if (action.action === "open" && !hasOpenTab(thread)) {
    await openTab(thread, browser, (id) => working.has(id), signal);
  }
  const tab = findTab(thread);
  const { page } = tab;
  if (action.action !== "read") {
    tab.notes.splice(0, tab.read);
    tab.read = 0;
  }
  if ("ref" in action && action.ref) {
    action = { ...action, ref: await findElement(tab, action.ref, action.expect) };
  }
  signal.throwIfAborted();
  await perform(page, action).catch((error: unknown) => {
    throw new Problem(
      "failed",
      "That did not work. " + hidePasswords(String(error)).slice(0, 1000),
    );
  });
  if (action.action !== "read") {
    await sleep(500);
  }
  signal.throwIfAborted();
  // A click can have opened another tab.
  return await readPage(findTab(thread), action.action === "read" ? action.after : 0);
}

/**
 * What Playwright calls the element that an answer named. `expect` is the line that a person approved,
 * which the page has to show still.
 */
async function findElement(tab: Tab, given: string, expect: string | null) {
  const ref = given.slice(tab.prefix.length);
  if (!tab.prefix || !given.startsWith(tab.prefix) || !(await tab.page.getByRef(ref).count())) {
    throw new Problem("failed", `Element ${given} is no longer on the page. Read the page again.`);
  }
  if (expect !== null) {
    const marker = "[ref=" + given + "]";
    const lines = (await pageText(tab)).split("\n");
    if (lines.find((line) => line.includes(marker))?.trim() !== expect) {
      throw new Problem("failed", "The page changed. Read it again.");
    }
  }
  return ref;
}

const timeout = 5000;

async function perform(page: Page, action: PageAction) {
  switch (action.action) {
    case "open": {
      const url = /^[a-z][\w+.-]*:/iu.test(action.url) ? action.url : "https://" + action.url;
      return await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    }
    case "read":
      return null;
    case "click":
      // oxlint-disable-next-line typescript/no-deprecated -- without it, a click waits for the page it opens
      return await page.getByRef(action.ref).click({ timeout, noWaitAfter: true });
    case "hover":
      return await page.getByRef(action.ref).hover({ timeout });
    case "fill":
      return await page.getByRef(action.ref).fill(action.text, { timeout });
    case "select":
      return await page.getByRef(action.ref).selectOption(action.text, { timeout });
    case "press":
      return action.ref
        ? await page.getByRef(action.ref).press(action.key, { timeout })
        : await page.keyboard.press(action.key);
  }
}

export const takePagePicture = (thread: string) =>
  inTab(thread, async () => {
    const { page } = findTab(thread);
    return await page.screenshot({ type: "jpeg", quality: 70, scale: "css" });
  });

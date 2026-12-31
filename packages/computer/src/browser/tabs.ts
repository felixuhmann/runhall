import type { Page } from "playwright-core";
import { Problem } from "../problem.ts";
import type { Browser } from "./chromium.ts";
import { within } from "./within.ts";

/** Each open tab takes memory, and threads never close theirs. */
const MAX_TABS = 10;

/**
 * `read` counts the notes that have been in an answer. They stay until the next action, because that
 * answer can be lost.
 */
export type Tab = { page: Page; notes: Array<string>; read: number; prefix: string };
/** The tab of each thread. The one used last is at the end. */
const tabs = new Map<string, Tab>();

/** The thread of each page. Include the pages behind popups. A person can switch back to one of them. */
export const owners = new Map<Page, string>();

export function forgetTabs() {
  tabs.clear();
  owners.clear();
}

export const tabOf = (page: Page) => [...tabs.values()].find((tab) => tab.page === page);

/** Whether a takeover for the thread shows this page. Those behind a popup are not its tab. */
export const isTabOf = (page: Page, thread: string) => tabs.get(thread)?.page === page;

/** Where the page leaves notes for its thread. */
export const notesOf = (thread: string) => tabs.get(thread)?.notes;

export function hasOpenTab(thread: string) {
  const tab = tabs.get(thread);
  return tab !== undefined && !tab.page.isClosed();
}

export function findTab(thread: string) {
  const tab = tabs.get(thread);
  if (!tab || tab.page.isClosed()) {
    throw new Problem(
      "failed",
      "This thread has no open page, or the browser was restarted. Open the page again. You are still signed in.",
    );
  }
  // Moves it to the end.
  tabs.delete(thread);
  tabs.set(thread, tab);
  return tab;
}

/** `isWorking` says whether an action is using the tab of a thread, which then stays open. */
export async function openTab(
  thread: string,
  { context, session }: Browser,
  isWorking: (thread: string) => boolean,
  signal: AbortSignal,
) {
  const [first] = context.pages();
  if (tabs.size === 0 && first?.url() === "about:blank") {
    setTab(thread, first, null);
  } else {
    // Match this target even if two threads open at once, or a popup appears in between.
    const url = "about:blank#" + crypto.randomUUID();
    const created = context.waitForEvent("page", (page) => page.url() === url);
    const [page] = await Promise.all([
      created,
      session.send("Target.createTarget", { url, background: true }),
    ]);
    if (signal.aborted) {
      void page.close().catch(() => null);
      signal.throwIfAborted();
    }
    setTab(thread, page, null);
  }
  const oldest = [...tabs.keys()].find((id) => !isWorking(id));
  if (oldest !== undefined && tabs.size > MAX_TABS) {
    closeTab(oldest);
  }
}

/** The thread loses its tab at once, even if the page takes long to close. */
export function closeTab(thread: string) {
  const tab = tabs.get(thread);
  tabs.delete(thread);
  void tab?.page.close().catch(() => null);
}

/** A page that opens another one hands its thread over, until that one closes. */
function setTab(thread: string, page: Page, opener: Tab | null) {
  const tab: Tab = { page, notes: opener?.notes ?? [], read: 0, prefix: "" };
  owners.set(page, thread);
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) {
      tab.prefix = "";
    }
  });
  tabs.set(thread, tab);
  page.on("popup", (popup) => {
    if (tabs.get(thread) === tab) {
      setTab(thread, popup, tab);
    }
  });
  page.on("close", () => {
    owners.delete(page);
    if (tabs.get(thread) === tab) {
      tabs.delete(thread);
      if (opener && !opener.page.isClosed()) {
        tabs.set(thread, opener);
      }
    }
  });
}

export async function showTab(thread: string) {
  const tab = tabs.get(thread);
  if (!tab) {
    return owners.size === 0;
  }
  return within(
    tab.page.bringToFront().then(() => true),
    false,
  );
}

import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { BrowserContext, Dialog, FileChooser, Page, Request } from "playwright-core";
import { pageScript } from "../page/script.ts";
import { currentDriver, driving } from "../takeover/driver.ts";
import { rememberPassword, secretWords } from "../takeover/passwords.ts";
import { record } from "../takeover/recording.ts";
import { closeChromium, startChromium } from "./chromium.ts";
import type { Browser } from "./chromium.ts";
import { saveDownload } from "./downloads.ts";
import { forgetTabs, notesOf, owners, tabOf } from "./tabs.ts";
import { within } from "./within.ts";

/** Pages can see it, so it has no name that they could know. */
export const ID = randomBytes(8).toString("hex");

/** Dialogs that came up while a person had the screen, who sees and answers them. */
const openDialogs = new Set<Dialog>();

let browser: Promise<Browser> | null = null;
let isClosing = false;

export const startBrowser = () => (browser ??= startChromium(prepare, forgetBrowser));

function forgetBrowser(wasReady: boolean) {
  forgetTabs();
  openDialogs.clear();
  browser = null;
  // Closed by a person or crashed. One that never started is tried again with the next request.
  if (wasReady && !isClosing) {
    startBrowser().catch(console.error);
  }
}

async function prepare(context: BrowserContext) {
  context.setDefaultTimeout(5000);
  const navigations = new Set<Request>();
  context.on("request", (request) => {
    if (!request.isNavigationRequest()) {
      return;
    }
    try {
      if (request.frame().parentFrame()) {
        return;
      }
    } catch {
      // A popup can start loading before Playwright has its frame.
    }
    navigations.add(request);
  });
  context.on("requestfinished", (request) => navigations.delete(request));
  context.on("requestfailed", (request) => navigations.delete(request));
  context.on("page", follow);
  context.on("dialog", (dialog) => void answer(dialog));
  await context.exposeBinding("_" + ID, (source, report: unknown) => {
    rememberPassword(report);
    record(source.page.url(), report);
  });
  await context.addInitScript(pageScript, { id: ID, pattern: secretWords.source });
  // Chromium opens the old tabs again, because only then does it keep sign-ins without an expiry date.
  const [first, ...others] = context.pages();
  await Promise.all(others.map((page) => page.close()));
  if (first) {
    follow(first);
    await first.goto("about:blank");
  }
  return navigations;
}

function follow(page: Page) {
  if (!driving()) {
    page.on("filechooser", skipChooser);
  }
  page.on("download", (download) => {
    const thread = owners.get(page);
    const notes = thread && !currentDriver() ? notesOf(thread) : undefined;
    void saveDownload(download, thread ?? null, notes);
  });
  page.on("crash", () => void page.close().catch(() => null));
  // A new window may have reached its first address before Playwright announces it.
  const visited = () => {
    if (page.url() !== "about:blank") {
      record(page.url(), { kind: "navigate" });
    }
  };
  visited();
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) {
      visited();
    }
  });
}

function skipChooser(chooser: FileChooser) {
  tabOf(chooser.page())?.notes.push(
    "The page opened a file chooser. Ask a person to choose the file.",
  );
}

/** Until the response arrives, waitForLoadState still sees the previous document. */
async function waitForNavigations({ context, navigations }: Browser) {
  const until = Date.now() + 8000;
  do {
    while (navigations.size && Date.now() < until) {
      await sleep(50);
    }
    const timeout = until - Date.now();
    if (timeout <= 0) {
      return;
    }
    await Promise.allSettled(
      context.pages().map((page) => page.waitForLoadState("domcontentloaded", { timeout })),
    );
  } while (navigations.size);
}

/** Leave the native file chooser to the person and wait for their last navigation on hand-back. */
export async function driveBrowser(driving: boolean) {
  const open = await within(startBrowser(), null);
  if (!open) {
    return;
  }
  for (const page of open.context.pages()) {
    page.off("filechooser", skipChooser);
    if (!driving) {
      page.on("filechooser", skipChooser);
    }
  }
  if (!driving) {
    await waitForNavigations(open);
  }
}

/** A dialog blocks its page. Nobody but a person who has the screen would answer it. */
async function answer(dialog: Dialog) {
  if (driving()) {
    openDialogs.add(dialog);
    return;
  }
  const page = dialog.page();
  const accept = dialog.type() === "alert" || dialog.type() === "beforeunload";
  const tab = page && tabOf(page);
  tab?.notes.push(
    `The page showed “${dialog.message().slice(0, 1000)}”. It was ${accept ? "accepted" : "cancelled"}.`,
  );
  await (accept ? dialog.accept() : dialog.dismiss()).catch(() => null);
}

export async function dismissDialogs() {
  await within(Promise.allSettled([...openDialogs].map((dialog) => dialog.dismiss())), null);
  openDialogs.clear();
}

export async function closeBrowser() {
  isClosing = true;
  const open = await browser?.catch(() => null);
  if (open) {
    await closeChromium(open);
  }
}

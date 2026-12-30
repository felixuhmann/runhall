import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  BrowserContext,
  CDPSession,
  Dialog,
  FileChooser,
  Locator,
  Page,
  Request,
} from "playwright-core";
import { HOME, makeFolder, spawnAsAgent } from "../agent.ts";
import type { ComputerPage, PageAction } from "../contract.ts";
import { startDesktop } from "../desktop/desktop.ts";
import { DOWNLOADS, downloadNotes, limitDownloads, saveDownload } from "./downloads.ts";
import { currentDriver, driving } from "../takeover/driver.ts";
import { focusedPage, owners } from "./focus.ts";
import { pageScript } from "../page/script.ts";
import { hidePasswords, rememberPassword, secretWords } from "../takeover/passwords.ts";
import { isProblem, Problem } from "../problem.ts";
import { record } from "../takeover/recording.ts";

const PROFILE = join(HOME, ".config/runhall-browser");
const DEBUGGING = "http://127.0.0.1:9222";
const PAGE_LIMIT = 16_000;
/** Each open tab takes memory, and threads never close theirs. */
const MAX_TABS = 10;

/** Pages can see it, so it has no name that they could know. */
const ID = randomBytes(8).toString("hex");

/**
 * `read` counts the notes that have been in an answer. They stay until the next action, because that
 * answer can be lost.
 */
type Tab = { page: Page; notes: Array<string>; read: number; prefix: string };
const working = new Map<string, () => void>();
/** The tab of each thread. The one used last is at the end. */
const tabs = new Map<string, Tab>();
/** Dialogs that came up while a person had the screen, who sees and answers them. */
const openDialogs = new Set<Dialog>();

type Browser = {
  program: ChildProcess;
  context: BrowserContext;
  session: CDPSession;
  navigations: Set<Request>;
};
let browser: Promise<Browser> | null = null;
let isClosing = false;

export const startBrowser = () => (browser ??= start());

async function start(): Promise<Browser> {
  await startDesktop();
  // Left over after a crash, and Chromium would take the profile for one in use.
  for (const lock of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    rmSync(join(PROFILE, lock), { force: true });
  }
  const program = spawnAsAgent([
    "chromium",
    // The container is the sandbox. Docker does not allow Chromium's own, and the second one hides the warning.
    "--no-sandbox",
    "--test-type",
    "--no-first-run",
    "--password-store=basic",
    "--disable-gpu",
    "--start-maximized",
    "--disable-features=Translate,MediaRouter",
    "--hide-crash-restore-bubble",
    "--force-prefers-reduced-motion",
    "--user-data-dir=" + PROFILE,
    "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=9222",
    "about:blank",
  ]);
  let isReady = false;
  program.on("exit", () => {
    tabs.clear();
    owners.clear();
    openDialogs.clear();
    browser = null;
    // Closed by a person or crashed. One that never started is tried again with the next request.
    if (isReady && !isClosing) {
      startBrowser().catch(console.error);
    }
  });
  try {
    while (!(await fetch(DEBUGGING + "/json/version").catch(() => null))?.ok) {
      if (program.exitCode !== null || program.signalCode !== null) {
        throw new Error("Chromium did not start");
      }
      await sleep(50);
    }
    // Loading it takes longer than everything else at the start, and commands do not need it.
    const { chromium } = await import("playwright-core");
    makeFolder(DOWNLOADS);
    const connection = await chromium.connectOverCDP(DEBUGGING, {
      artifactsDir: DOWNLOADS,
      isLocal: true,
    });
    const [context] = connection.contexts();
    if (!context) {
      throw new Error("Chromium has no profile");
    }
    const navigations = await prepare(context);
    isReady = true;
    const session = await connection.newBrowserCDPSession();
    await limitDownloads(session);
    return { program, context, session, navigations };
  } catch (error) {
    program.kill();
    throw error;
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
    const notes = thread && !currentDriver() ? tabs.get(thread)?.notes : undefined;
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

const tabOf = (page: Page) => [...tabs.values()].find((tab) => tab.page === page);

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

function findTab(thread: string) {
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

async function openTab(thread: string, browser: Browser, signal: AbortSignal) {
  const { context, session } = browser;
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
  const oldest = [...tabs].find(([id]) => !working.has(id));
  if (oldest && tabs.size > MAX_TABS) {
    tabs.delete(oldest[0]);
    void oldest[1].page.close().catch(() => null);
  }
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
    const tab = tabs.get(thread);
    tabs.delete(thread);
    void tab?.page.close().catch(() => null);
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
  if (action.action === "open" && (!tabs.has(thread) || tabs.get(thread)?.page.isClosed())) {
    await openTab(thread, browser, signal);
  }
  const tab = findTab(thread);
  const { page } = tab;
  if (action.action !== "read") {
    tab.notes.splice(0, tab.read);
    tab.read = 0;
  }
  if ("ref" in action && action.ref) {
    const ref = action.ref.slice(tab.prefix.length);
    if (!tab.prefix || !action.ref.startsWith(tab.prefix) || !(await page.getByRef(ref).count())) {
      throw new Problem(
        "failed",
        `Element ${action.ref} is no longer on the page. Read the page again.`,
      );
    }
    if (action.expect !== null) {
      const marker = "[ref=" + action.ref + "]";
      const snapshot = await pageText(tab);
      if (
        snapshot
          .split("\n")
          .find((line) => line.includes(marker))
          ?.trim() !== action.expect
      ) {
        throw new Problem("failed", "The page changed. Read it again.");
      }
    }
    action = { ...action, ref };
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

/** Compare approvals with exactly what the agent and the card saw, even on a later page of text. */
async function pageText(tab: Tab) {
  const snapshot = await hideFields(tab.page, await tab.page.ariaSnapshot({ mode: "ai" }));
  // Playwright keeps references within a document. Numbering starts over on a new one.
  if (!tab.prefix) {
    tab.prefix = randomBytes(4).toString("hex") + "_";
  }
  return hidePasswords(snapshot).replaceAll(/\[ref=(\w+)\]/gu, "[ref=" + tab.prefix + "$1]");
}

async function readPage(tab: Tab, after: number): Promise<ComputerPage> {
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
async function hideFields(page: Page, text: string) {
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
  field
    .evaluate(
      (element, id) =>
        window[`fields_${id}`]?.wasPassword(element) ?? element.getAttribute("type") === "password",
      ID,
      { timeout: 1000 },
    )
    .catch(() => true);

export const takePagePicture = (thread: string) =>
  inTab(thread, async () => {
    const { page } = findTab(thread);
    return await page.screenshot({ type: "jpeg", quality: 70, scale: "css" });
  });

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
  await Promise.all(
    frames.map((frame) =>
      within(
        frame.evaluate((id) => window[`fields_${id}`]?.flush(), ID),
        null,
      ),
    ),
  );
}

/** A page that hangs, for example in a dialog, never answers. */
const within = <Result, Other>(answer: Promise<Result>, otherwise: Other) =>
  Promise.race([answer.catch(() => otherwise), sleep(2000, otherwise)]);

/** Only a browser that closes itself writes all sign-ins to the disk. A signal loses the last ones. */
export async function closeBrowser() {
  isClosing = true;
  const open = await browser?.catch(() => null);
  if (open && open.program.exitCode === null) {
    const ended = once(open.program, "exit");
    const session = await open.context.browser()?.newBrowserCDPSession();
    await session?.send("Browser.close").catch(() => null);
    await Promise.race([ended, sleep(10_000)]);
  }
}

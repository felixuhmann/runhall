import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { BrowserContext, CDPSession, Request } from "playwright-core";
import { HOME, makeFolder, spawnAsAgent } from "../agent.ts";
import { startDesktop } from "../desktop/desktop.ts";
import { DOWNLOADS, limitDownloads } from "./downloads.ts";

const PROFILE = join(HOME, ".config/runhall-browser");
const DEBUGGING = "http://127.0.0.1:9222";

export type Browser = {
  program: ChildProcess;
  context: BrowserContext;
  session: CDPSession;
  navigations: Set<Request>;
};

/**
 * Starts Chromium and connects to it. `prepare` gets the profile before anyone uses it and returns the
 * navigations that are under way. `onExit` hears whether Chromium had started before it ended.
 */
export async function startChromium(
  prepare: (context: BrowserContext) => Promise<Set<Request>>,
  onExit: (wasReady: boolean) => void,
): Promise<Browser> {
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
  program.on("exit", () => onExit(isReady));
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

/** Only a browser that closes itself writes all sign-ins to the disk. A signal loses the last ones. */
export async function closeChromium({ program, context }: Browser) {
  if (program.exitCode === null) {
    const ended = once(program, "exit");
    const session = await context.browser()?.newBrowserCDPSession();
    await session?.send("Browser.close").catch(() => null);
    await Promise.race([ended, sleep(10_000)]);
  }
}

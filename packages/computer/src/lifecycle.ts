import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import type { ServerType } from "@hono/node-server";
import { closeBrowser } from "./browser/browser.ts";
import { downloading } from "./browser/downloads.ts";
import { runningCommands } from "./commands/commands.ts";
import { viewerCount } from "./desktop/viewers.ts";
import { currentDriver } from "./takeover/driver.ts";

let asleep = false;
let openRequests = 0;
let lastUse = Date.now();
let server: ServerType | null = null;

export const isAsleep = () => asleep;

/** The server that falling asleep closes. */
export function sleepWith(started: ServerType) {
  server = started;
}

/** The computer stays awake until the same number of requests has ended. */
export function requestBegins() {
  openRequests += 1;
}

export function requestEnds() {
  openRequests -= 1;
}

/** Counts the idle time from now on. */
export function noteUse() {
  lastUse = Date.now();
}

export const isInUse = () =>
  downloading() > 0 ||
  runningCommands() > 0 ||
  viewerCount() > 0 ||
  currentDriver() !== null ||
  openRequests > 0;

export function idleSeconds() {
  const now = Date.now();
  if (isInUse()) {
    lastUse = now;
  }
  return Math.max(0, now - lastUse) / 1000;
}

/**
 * This process decides about sleep and also receives the commands. A request therefore comes before the
 * decision and is done, or it finds a closed door and the caller wakes the computer again.
 */
export async function goToSleep() {
  if (asleep) {
    return;
  }
  asleep = true;
  const closed = server && once(server.close(), "close");
  await Promise.race([closeBrowser().catch(() => null), sleep(10_000)]);
  await Promise.race([closed, sleep(1000)]);
  process.exit(0);
}

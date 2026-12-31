import { setTimeout as sleep } from "node:timers/promises";
import { logFailure } from "../../platform/failure-log.ts";
import type { Listener } from "../../platform/queue.ts";
import { endCommands } from "./commands.service.ts";
import type { Host } from "./host.service.ts";
import { removeLeftovers, isAway } from "./host.service.ts";
import { wakeAsked } from "./wake.service.ts";

/** Wakes up to this many at once for people. */
const WAKES = 5;
const CLEANING_MS = 30_000;

/** Wakes computers for people, and removes old ones until the returned function is called. */
export async function workOnComputers(
  host: Host,
  listener: Listener,
): Promise<() => Promise<void>> {
  await listener.endings(WAKES, (ending, signal) => endCommands(host, ending, signal));
  await listener.wakes(WAKES, (asked, signal) => wakeAsked(host, asked, signal));
  const stopping = new AbortController();
  const cleaning = (async () => {
    while (!stopping.signal.aborted) {
      await removeLeftovers(host).catch((error: unknown) => {
        // Docker comes back, and this looks again.
        if (!isAway(error)) {
          logFailure("Removing old computers failed", error);
        }
      });
      await sleep(CLEANING_MS, undefined, { signal: stopping.signal }).catch(() => undefined);
    }
  })();
  return async () => {
    stopping.abort();
    await cleaning;
  };
}

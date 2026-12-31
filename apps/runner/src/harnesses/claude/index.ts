import { setTimeout as sleep } from "node:timers/promises";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { DeviceHarness } from "@company/shared";
import { findProgram } from "../../system/host.ts";
import type { Host } from "../../system/host.ts";
import type { Harness } from "../harness.ts";
import { installed } from "../installed.ts";
import { oneByOne } from "../queue.ts";
import { payerOf } from "./account.ts";
import { refused } from "./failures.ts";
import { limitsOf } from "./limits.ts";
import { optionsFor } from "./options.ts";
import { runTurn } from "./turn.ts";

/** The first version that all of this was tried with. */
export const LOWEST_VERSION = "2.1.358";

/** How long it may take to say what is left of a plan. */
const LIMITS_MS = 5000;

/** What is left of the plan. Asks no model. Null when Claude Code does not say, which changes nothing. */
async function readLimits(asking: ReturnType<typeof query>) {
  try {
    const said = await Promise.race([
      asking.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
      sleep(LIMITS_MS, null, { ref: false }),
    ]);
    return limitsOf(said, new Date());
  } catch {
    // A later SDK may not even have it.
    return null;
  }
}

/** Claude Code of the person, with their own sign-in. `device` is the folder of the device. */
export function claude(host: Host, device: string): Harness {
  async function report(): Promise<DeviceHarness> {
    const harness = "claude" as const;
    const found = await installed(host, harness, LOWEST_VERSION);
    if (typeof found !== "string") {
      return found;
    }
    const program = found;
    const over = Promise.withResolvers<void>();
    const asking = query({
      // It never asks the model anything.
      prompt: (async function* () {
        await over.promise;
        yield* [];
      })(),
      options: { ...(await optionsFor(host, program)), cwd: device, persistSession: false },
    });
    try {
      const { account, models } = await Promise.race([
        asking.initializationResult(),
        sleep(60_000, undefined, { ref: false }).then(() => {
          throw new Error("Claude Code did not start");
        }),
      ]);
      const payer = payerOf(account);
      return payer
        ? {
            state: "ready",
            harness,
            ...payer,
            limits: payer.pays === "plan" ? await readLimits(asking) : null,
            models: models.map(({ value, displayName }) => ({
              name: value,
              title: displayName,
              contextWindow: null,
            })),
          }
        : { state: "signed_out", harness };
    } catch {
      return { state: "signed_out", harness };
    } finally {
      over.resolve();
      asking.close();
    }
  }

  return {
    name: "claude",
    report,
    run: oneByOne(async (begin, io) => {
      const program = await findProgram(host, "claude");
      if (!program) {
        throw refused("signed_out");
      }
      const at = { host, device, program };
      if (!(await runTurn(begin, io, at))) {
        await runTurn({ ...begin, resume: null }, io, at);
      }
    }),
  };
}

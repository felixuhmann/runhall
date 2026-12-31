import { mkdir } from "node:fs/promises";
import type { DeviceHarness, ReadyHarness, TurnBegin } from "@company/shared";
import { accountIn } from "../../chatgpt/login.ts";
import { findProgram } from "../../system/host.ts";
import type { Host } from "../../system/host.ts";
import type { Harness, HarnessFailure, HarnessTurn } from "../harness.ts";
import { installed } from "../installed.ts";
import { oneByOne } from "../queue.ts";
import { refused } from "./failures.ts";
import { modelsFor } from "./models.ts";
import { homeIn } from "./settings.ts";
import { runTurn } from "./turn.ts";

/** The first version that all of this was tried with. */
export const LOWEST_VERSION = "0.180.0";

/** Codex of the person, with a sign-in to ChatGPT of its own. `device` is the folder of the device. */
export function codex(host: Host, device: string): Harness {
  const env = () => ({
    ...Object.fromEntries(
      Object.entries(host.env).filter(([name]) => !/^(?:CODEX|OPENAI)_/u.test(name)),
    ),
    PATH: host.path,
    CODEX_HOME: homeIn(device),
  });
  /** What ends each turn that runs now, and the account that it uses. */
  const running = new Map<(problem: HarnessFailure) => void, string>();
  /** What OpenAI offered last, and to which account. */
  let listed: { account: string; models: ReadyHarness["models"] } | null = null;

  async function report(): Promise<DeviceHarness> {
    const harness = "codex" as const;
    await mkdir(homeIn(device), { recursive: true, mode: 0o700 });
    const account = await accountIn(device);
    for (const [end, its] of running) {
      if (its !== account) {
        end(refused("signed_out"));
      }
    }
    const found = await installed(host, harness, LOWEST_VERSION, { CODEX_HOME: homeIn(device) });
    if (typeof found !== "string") {
      return found;
    }
    if (!account) {
      return { state: "signed_out", harness };
    }
    try {
      const models = await modelsFor(host, device, account);
      if (models === "gone" && (await accountIn(device))) {
        // Someone signed in with another account meanwhile.
        return await report();
      }
      if (models === "gone" || models === "refused") {
        for (const end of running.keys()) {
          end(refused("signed_out"));
        }
        return { state: "signed_out", harness };
      }
      listed = { account, models };
    } catch {
      // OpenAI is out of reach. What it offered before is still true, as far as anyone knows.
    }
    if ((await accountIn(device)) !== account) {
      return report();
    }
    const models = listed?.account === account ? listed.models : [];
    // OpenAI does not tell an app what is left of the plan.
    return { state: "ready", harness, pays: "plan", plan: null, limits: null, models };
  }

  async function work(begin: TurnBegin, io: HarnessTurn): Promise<void> {
    const program = await findProgram(host, "codex");
    const account = await accountIn(device);
    if (!program || !account) {
      throw refused("signed_out");
    }
    const checkAccount = async () => (await accountIn(device)) === account;
    const settings = { host, device, program, env: env(), account, checkAccount, running };
    await runTurn(begin, io, settings);
  }

  return { name: "codex", report, run: oneByOne(work) };
}

import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { readOrigin } from "../connection/origin.ts";
import { pair } from "../connection/pairing.ts";
import { install } from "../device/autostart.ts";
import { programIn } from "../device/folder.ts";
import type { Host } from "../system/host.ts";

/** Does the work of the service in this terminal, until the device is disconnected. */
export async function keepRunning(
  { node }: Host,
  folder: string,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    const code = await new Promise<number | null>((resolve) => {
      const runner = spawn(node, [programIn(folder), "run", folder], { stdio: "inherit" });
      const stop = () => runner.kill();
      signal.addEventListener("abort", stop, { once: true });
      runner.once("exit", (exit) => {
        signal.removeEventListener("abort", stop);
        resolve(exit);
      });
    });
    if (code === 0) {
      return;
    }
    await sleep(1000, undefined, { signal }).catch(() => undefined);
  }
}

/** Connects this computer, and has the runner start by itself where that works. Returns the exit code. */
export async function connect(
  host: Host,
  address: string,
  {
    name,
    isForeground,
    program,
    say,
    signal,
  }: {
    name: string | undefined;
    isForeground: boolean;
    program: Uint8Array;
    say: (line: string) => void;
    signal: AbortSignal;
  },
): Promise<number> {
  const origin = readOrigin(address);
  try {
    const { folder, workspace, person } = await pair(host, {
      origin,
      name,
      program,
      opensBrowser: !isForeground,
      say,
      signal,
    });
    say(`Connected to ${workspace} as ${person}.`);
    say("To undo this, press Disconnect in Your devices.");
    if (!isForeground && (await install(host, folder, say))) {
      say("It starts by itself whenever you log in. You can close this window.");
      return 0;
    }
    say("Keep this window open.");
    await keepRunning(host, folder, signal);
    return 0;
  } catch (error) {
    if (signal.aborted) {
      return 130;
    }
    throw error;
  }
}

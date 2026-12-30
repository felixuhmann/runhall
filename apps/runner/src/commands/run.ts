import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { watch } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { runnerFile } from "@company/shared";
import { stayAwake } from "../system/awake.ts";
import { SIGNED } from "../chatgpt/server.ts";
import { signOut } from "../chatgpt/login.ts";
import { isDeviceFolder, programIn, readDevice } from "../device/folder.ts";
import type { Harness } from "../harnesses/harness.ts";
import type { Host } from "../system/host.ts";
import { stayConnected } from "../connection/socket.ts";
import { uninstall } from "../device/autostart.ts";
import { openTurns } from "../turns/turns.ts";

/** Anything but 0 has the service start the runner again, then with the new program. */
const UPDATED = 75;

export const versionOf = (program: Uint8Array) =>
  createHash("sha256").update(program).digest("hex");

/** Gets the program that the installation has now. */
async function update(origin: string, folder: string, version: string) {
  const response = await fetch(origin + runnerFile(version, "mjs"), {
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  const program = new Uint8Array(await response.arrayBuffer());
  if (versionOf(program) !== version) {
    throw new Error("The download of the new version was not complete.");
  }
  const next = programIn(folder) + ".new";
  await writeFile(next, program, { mode: 0o700 });
  await rename(next, programIn(folder));
}

/** What the service runs for one device. Returns the exit code. */
export async function run(
  host: Host,
  folder: string,
  version: string,
  {
    say,
    signal,
    harnesses,
  }: { say: (line: string) => void; signal: AbortSignal; harnesses: Array<Harness> },
): Promise<number> {
  if (!isDeviceFolder(folder)) {
    throw new Error("This is not a folder of Runhall.");
  }
  const device = readDevice(folder);
  const turns = openTurns(harnesses, { say, stayAwake: () => stayAwake(host.platform) });
  // The person signs in or out with a command of their own.
  const watching = watch(folder, (_, name) => {
    if (name === SIGNED) {
      void turns.report();
    }
  });
  const end = device
    ? await stayConnected(device, version, { say, signal, turns })
    : { kind: "gone" as const };
  watching.close();
  turns.end();
  if (device && end?.kind === "outdated") {
    await update(device.origin, folder, end.version);
    say("Updated");
    return UPDATED;
  }
  if (end?.kind === "gone") {
    await signOut(folder);
    await uninstall(host, folder);
    say("Disconnected");
  }
  return 0;
}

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

import { watch } from "node:fs";
import { signInsIn } from "../chatgpt/login.ts";
import { signOut } from "../chatgpt/tokens.ts";
import { stayConnected } from "../connection/socket.ts";
import { update } from "../connection/update.ts";
import { uninstall } from "../device/autostart.ts";
import { isDeviceFolder, readDevice, SIGNED } from "../device/folder.ts";
import type { Harness } from "../harnesses/harness.ts";
import { createMasker } from "../masking/masker.ts";
import { stayAwake } from "../system/awake.ts";
import type { Host } from "../system/host.ts";
import { openTurns } from "../turns/turns.ts";

/** Anything but 0 has the service start the runner again, then with the new program. */
const UPDATED = 75;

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
  const turns = openTurns(harnesses, {
    say,
    stayAwake: () => stayAwake(host.platform),
    masker: createMasker(() => signInsIn(folder)),
    platform: host.platform,
  });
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

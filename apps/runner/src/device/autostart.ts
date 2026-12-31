import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import type { Host } from "../system/host.ts";
import { removeFolder, removeKey } from "./folder.ts";
import { plist } from "./launchd.ts";
import { unit } from "./systemd.ts";

/** One for each device, so that ending one leaves the others alone. */
function jobOf({ home, platform }: Host, folder: string) {
  const id = basename(folder);
  if (platform === "macos") {
    const name = "com.runhall.device." + id;
    return { name, file: resolve(home, "Library/LaunchAgents", name + ".plist") };
  }
  const name = "runhall-device-" + id + ".service";
  return { name, file: resolve(home, ".config/systemd/user", name) };
}

/**
 * Starts the runner now and at every login. Returns false where nothing can do that, such as in a
 * container.
 */
export async function install(
  host: Host,
  folder: string,
  say: (line: string) => void,
): Promise<boolean> {
  const { name, file } = jobOf(host, folder);
  await mkdir(dirname(file), { recursive: true });
  if (host.platform === "macos") {
    await writeFile(file, plist(host, name, folder), { mode: 0o600 });
    if ((await host.run("launchctl", ["bootstrap", "gui/" + host.uid, file])) !== null) {
      return true;
    }
  } else {
    await writeFile(file, unit(host, folder), { mode: 0o600 });
    if (
      (await host.run("systemctl", ["--user", "daemon-reload"])) !== null &&
      (await host.run("systemctl", ["--user", "enable", "--now", name])) !== null
    ) {
      if ((await host.run("loginctl", ["enable-linger"])) === null) {
        say(
          "This computer stops it when you log out. An administrator can allow lingering for you.",
        );
      }
      return true;
    }
  }
  await rm(file, { force: true });
  return false;
}

/**
 * Removes everything that belongs to one device. The service manager can end this process halfway. So
 * the key goes first, and until the job is gone the next start goes on from here.
 */
export async function uninstall(host: Host, folder: string): Promise<void> {
  const { name, file } = jobOf(host, folder);
  const isInstalled = existsSync(file);
  await removeKey(folder);
  if (isInstalled && host.platform === "linux") {
    await host.run("systemctl", ["--user", "disable", name]);
  }
  await rm(file, { force: true });
  await removeFolder(folder);
  if (isInstalled) {
    // On macOS this ends the process that asks for it.
    await (host.platform === "macos"
      ? host.run("launchctl", ["bootout", "gui/" + host.uid + "/" + name])
      : host.run("systemctl", ["--user", "daemon-reload"]));
  }
}

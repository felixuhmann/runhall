import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { uuid } from "@company/shared";
import { z } from "zod";
import type { Host } from "../system/host.ts";

/** What this computer keeps about one connection to one workspace. The name of its folder is its ID. */
const storedDevice = z.object({ origin: z.string(), key: z.string() });
export type StoredDevice = z.infer<typeof storedDevice>;

export const DEVICES = "devices";
export const programIn = (folder: string) => resolve(folder, "runhall.mjs");
export const logIn = (folder: string) => resolve(folder, "runner.log");
const threadsIn = (folder: string) => resolve(folder, "threads");
/** Where the harness works for one thread. */
export const threadIn = (folder: string, conversationId: string) =>
  resolve(threadsIn(folder), conversationId);
/** The key that the device signs in to Runhall with. */
export const keyIn = (folder: string) => resolve(folder, "device.json");

/** Where a person finds all devices, without the name of their home folder. */
export function devicesFolder({ data, home }: Host): string {
  const folder = resolve(data, DEVICES);
  return folder.startsWith(home + "/") ? "~" + folder.slice(home.length) : folder;
}

/** Removing a device removes its folder, so nothing else may ever pass for one. */
export const isDeviceFolder = (folder: string) =>
  basename(dirname(folder)) === DEVICES &&
  uuid.safeParse(basename(folder)).success &&
  existsSync(programIn(folder));

/** The program goes along, because `npx` can empty its cache at any time. Only this person reads it. */
export async function saveDevice(
  host: Host,
  id: string,
  device: StoredDevice,
  program: Uint8Array,
): Promise<string> {
  const folder = resolve(host.data, DEVICES, id);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await writeFile(keyIn(folder), JSON.stringify(device), { mode: 0o600 });
  await writeFile(programIn(folder), program, { mode: 0o700 });
  return folder;
}

/** Null once the key is gone, which is the first thing that Disconnect removes. */
export function readDevice(folder: string): StoredDevice | null {
  try {
    return storedDevice.parse(JSON.parse(readFileSync(keyIn(folder), "utf8")));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export const removeKey = (folder: string) => rm(keyIn(folder), { force: true });

/** What a file holds now, to see whether it changes. */
export const stateOf = (path: string): Promise<string> =>
  readFile(path).then(
    (content) => createHash("sha256").update(content).digest("hex"),
    (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "ENOENT"
        ? "absent"
        : "unreadable",
  );

/** Leaves the files that a harness made for the person. */
export async function removeFolder(folder: string) {
  const threads = threadsIn(folder);
  const made = existsSync(threads) ? await readdir(threads) : [];
  // Only empty ones go.
  for (const one of [...made.map((name) => resolve(threads, name)), threads]) {
    await rmdir(one).catch(() => undefined);
  }
  const rest = existsSync(folder) ? await readdir(folder) : [];
  for (const name of rest) {
    if (resolve(folder, name) !== threads) {
      await rm(resolve(folder, name), { recursive: true, force: true });
    }
  }
  await rmdir(folder).catch(() => undefined);
}

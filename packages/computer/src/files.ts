import { createWriteStream } from "node:fs";
import { link, lstat, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { askAsAgent, atHome, giveToAgent, HOME, makeFolder } from "./agent.ts";
import { Problem } from "./problem.ts";

/** On the same volume as every file, which gets its name only once it is complete. */
const UPLOADS = join(HOME, ".runhall/uploads");

/** Left over after a crash. */
export const removeUploads = () => rm(UPLOADS, { recursive: true, force: true });

let homeBytes: number | null = null;

/** In bytes, or null until it is measured. */
export const homeSize = () => homeBytes;

export async function measureHome() {
  homeBytes = Number.parseInt(await askAsAgent(["du", "--summarize", "--bytes", HOME]), 10);
}

export async function findFile(given: string) {
  const path = atHome(given);
  const file = await stat(path).catch(() => null);
  if (file?.isDirectory()) {
    throw new Problem("invalid", "This is a folder. Pack it into one file first.");
  }
  if (!file?.isFile()) {
    throw new Problem("not_found", "There is no file at " + path);
  }
  return { path, size: file.size };
}

function writablePath(given: string) {
  const path = atHome(given);
  if (!path.startsWith(HOME + "/")) {
    throw new Problem("invalid", "Files are written into the home folder only.");
  }
  return path;
}

export async function putFile(content: Readable, given: string, overwrite: boolean) {
  const path = writablePath(given);
  makeFolder(UPLOADS);
  const part = join(UPLOADS, crypto.randomUUID());
  try {
    await pipeline(content, createWriteStream(part));
    makeFolder(dirname(path));
    giveToAgent(part);
    if (overwrite) {
      await rename(part, path);
    } else {
      await putOnce(part, path);
    }
  } finally {
    await rm(part, { force: true });
  }
}

/** A hard link publishes the whole file only if the name is still free. A retry may find its own bytes. */
async function putOnce(part: string, path: string) {
  try {
    await link(part, path);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) {
      throw error;
    }
    const file = await lstat(path);
    if (file.isFile()) {
      try {
        await askAsAgent(["cmp", "--silent", "--", part, path]);
        return;
      } catch (error) {
        // cmp exits with 1 for different bytes and 2 when it could not compare.
        if (!(error instanceof Error && "code" in error && error.code === 1)) {
          throw new Problem("failed", "Could not compare the existing file at " + path);
        }
      }
    }
    throw new Problem("exists", "A different file already exists at " + path);
  }
}

/** Unpacks a zip into a new folder. One that is there already stays as it is. */
export async function putFolder(content: Readable, given: string) {
  const path = writablePath(given);
  if (await isThere(path)) {
    return;
  }
  makeFolder(UPLOADS);
  const folder = join(UPLOADS, crypto.randomUUID());
  const zip = folder + ".zip";
  try {
    await pipeline(content, createWriteStream(zip));
    giveToAgent(zip);
    makeFolder(folder);
    await askAsAgent(["unzip", "-q", zip, "-d", folder]).catch((error: unknown) => {
      console.error(error);
      throw new Problem("failed", "Could not unpack a folder to " + path);
    });
    makeFolder(dirname(path));
    await rename(folder, path).catch(async (error: unknown) => {
      // The same request came twice at once, and the other one was first.
      if (!(await isThere(path))) {
        throw error;
      }
    });
  } finally {
    await rm(zip, { force: true });
    await rm(folder, { recursive: true, force: true });
  }
}

const isThere = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

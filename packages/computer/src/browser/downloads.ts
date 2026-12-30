import { existsSync } from "node:fs";
import { link, stat } from "node:fs/promises";
import { basename, join, parse } from "node:path";
import type { CDPSession, Download } from "playwright-core";
import { HOME, makeFolder } from "../agent.ts";
import { settings } from "../settings.ts";

export const DOWNLOADS = join(HOME, ".runhall/downloads");

const pending = new Map<string, Array<string> | undefined>();
export const downloading = () => pending.size;

/** Keep a progress note separate from completed notes, which the next action clears. */
export const downloadNotes = (notes: Array<string>) =>
  [...pending].flatMap(([file, owner]) => (owner === notes ? ["Downloading to ~/" + file] : []));

/** Playwright reports completion. Chromium also reports how much is on disk while the file is growing. */
export async function limitDownloads(session: CDPSession) {
  session.on("Browser.downloadProgress", ({ guid, state, totalBytes, receivedBytes }) => {
    if (state === "inProgress" && Math.max(totalBytes, receivedBytes) > settings.DOWNLOAD_BYTES) {
      void session.send("Browser.cancelDownload", { guid }).catch(() => null);
    }
  });
  await session.send("Browser.setDownloadBehavior", {
    behavior: "allowAndName",
    downloadPath: DOWNLOADS,
    eventsEnabled: true,
  });
}

function destination(folder: string, filename: string) {
  const { name, ext } = parse(basename(filename));
  for (let number = 1; ; number += 1) {
    const file = join(folder, name + (number === 1 ? "" : " " + number) + ext);
    if (!pending.has(file) && !existsSync(join(HOME, file))) {
      return file;
    }
  }
}

export async function saveDownload(
  download: Download,
  thread: string | null,
  notes: Array<string> | undefined,
) {
  const folder = thread ? join("threads", thread) : "Downloads";
  const file = destination(folder, download.suggestedFilename());
  pending.set(file, notes);
  const timeout = Promise.withResolvers<null>();
  const timer = setTimeout(() => timeout.resolve(null), settings.DOWNLOAD_SECONDS * 1000);
  let result: string;
  try {
    makeFolder(join(HOME, folder));
    const source = await Promise.race([download.path(), timeout.promise]);
    if (source === null) {
      void download.cancel().catch(() => null);
      result = "The download was stopped at the time limit.";
    } else if ((await stat(source)).size > settings.DOWNLOAD_BYTES) {
      result = "The download was stopped at the size limit.";
    } else {
      // A file from the chat can arrive while the download is running. Never replace it.
      await link(source, join(HOME, file));
      result = "Downloaded to ~/" + file;
    }
  } catch {
    result = "The download failed or reached the size limit.";
  }
  clearTimeout(timer);
  pending.delete(file);
  void download.delete().catch(() => null);
  notes?.push(result);
}

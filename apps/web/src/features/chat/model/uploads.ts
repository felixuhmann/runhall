import { FILE_LIMIT, FILE_SIZE_LIMIT } from "@company/shared";
import type { ThreadFile } from "@company/shared";

/** A file on its way to a message that is not sent yet. */
export type Upload = ThreadFile &
  (
    | { state: "uploading"; /** From 0 to 1. */ progress: number }
    | { state: "ready" }
    | { state: "failed"; why: string }
  );

/** Why the message cannot go yet. Null when every file has arrived. */
export function whyNotReady(files: Array<Pick<Upload, "state">>): string | null {
  if (files.some(({ state }) => state === "uploading")) {
    return "Your files are still uploading. Send this once they are done.";
  }
  return files.some(({ state }) => state === "failed")
    ? "A file was not uploaded. Try it again or remove it."
    : null;
}

/** Those of the chosen files that a message with `count` of them can still take, and why not all. */
export function thoseThatFit<Chosen extends { name: string; size: number }>(
  chosen: Array<Chosen>,
  count: number,
): { fitting: Array<Chosen>; problem: string | null } {
  const free = FILE_LIMIT - count;
  const small = chosen.filter(({ size }) => size <= FILE_SIZE_LIMIT);
  const large = chosen.filter(({ size }) => size > FILE_SIZE_LIMIT);
  const problems = [
    large.length > 0 &&
      `A file can have up to 25 MB, so ${large.map(({ name }) => name).join(", ")} was left out.`,
    small.length > free &&
      `A message can have up to ${FILE_LIMIT} files, so the last ones were left out.`,
  ].filter((part) => part !== false);
  return { fitting: small.slice(0, free), problem: problems.join(" ") || null };
}

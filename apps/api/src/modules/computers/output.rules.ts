import { stripVTControlCharacters } from "node:util";
import type { CommandOutput } from "@company/computer";

/** Characters, which have up to 4 bytes. One answer of a computer has 64 KB, so it holds the start. */
const HEAD = 10_000;
/** Characters, and the bytes that are read for them. Start and end never overlap. */
export const TAIL = 20_000;
/** The same while a command goes on, for the model and for the people who watch. */
export const LATEST = 2000;

type Part = Pick<CommandOutput, "output" | "next" | "size">;

/**
 * As a terminal shows it in the end: without colours, and only the last state of a progress bar.
 * Every output passes here, so no character that nobody can see gets any further.
 */
export const plain = (output: string) =>
  stripVTControlCharacters(output)
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r", line.length - 2) + 1))
    .join("\n")
    .replaceAll(/[^\P{Cc}\t\n]/gu, "");

/**
 * Shortens a long output. `start` is the log from its beginning and `end` its last bytes. Bytes that
 * are no text were replaced on the way, so only the offsets say how much was read.
 */
export function cutOutput(start: Part, end: Part): string {
  const isWhole = start.next === end.size;
  const first = plain(start.output);
  if (isWhole && first.length <= HEAD + TAIL) {
    return first;
  }
  const head = first.slice(0, HEAD).toWellFormed();
  const tail = (isWhole ? first : plain(end.output)).slice(-TAIL).toWellFormed();
  return `${head}\n... The middle of ${end.size} bytes is left out ...\n${tail}`;
}

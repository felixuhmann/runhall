import type { ThreadFile } from "@company/shared";
import { inputPath } from "../computers/folders.rules.ts";

const sizes = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
function sizeText(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} bytes`;
  }
  return bytes < 1_000_000
    ? `${sizes.format(bytes / 1000)} KB`
    : `${sizes.format(bytes / 1_000_000)} MB`;
}

/** Stands below the words that the files came with, for the model. */
export const filesText = (files: Array<ThreadFile>) =>
  files.length === 0
    ? ""
    : `\n\n[Sent with files: ${files.map((file) => `${inputPath(file)} (${sizeText(file.size)})`).join(", ")}]`;

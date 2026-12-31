import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

/** What a file holds now, to see whether it changes. */
export const stateOf = (path: string): Promise<string> =>
  readFile(path).then(
    (content) => createHash("sha256").update(content).digest("hex"),
    (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "ENOENT"
        ? "absent"
        : "unreadable",
  );

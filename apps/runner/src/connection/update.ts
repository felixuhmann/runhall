import { createHash } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";
import { runnerFile } from "@company/shared";
import { programIn } from "../device/folder.ts";

export const versionOf = (program: Uint8Array) =>
  createHash("sha256").update(program).digest("hex");

/** Gets the program that the installation has now. */
export async function update(origin: string, folder: string, version: string) {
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

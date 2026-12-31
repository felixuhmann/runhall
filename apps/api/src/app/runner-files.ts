import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RunnerFiles } from "../modules/devices/devices.service.ts";

const folder = resolve(import.meta.dirname, "../../../runner/dist");

/** What `pnpm run build` made of `apps/runner`. A change needs a restart, so that all of it fits. */
export function readRunner(): RunnerFiles {
  const program = new Uint8Array(readFileSync(resolve(folder, "runhall.mjs")));
  return {
    version: createHash("sha256").update(program).digest("hex"),
    program,
    package: new Uint8Array(readFileSync(resolve(folder, "runner.tgz"))),
  };
}

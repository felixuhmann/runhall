import { spawnSync } from "node:child_process";
import { writeFileSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
const id = "probe-" + randomUUID() + ".ts";
const probes = [
  "import {connect} from '@company/db'",
  "import type {connect} from '@company/db'",
  "export {connect} from '@company/db'",
  "export const probe = import('@company/db')",
];
for (const dir of [
  "apps/api/src/repositories",
  "apps/api/src/controllers",
  "apps/api/src/services",
  "apps/web/src",
]) {
  const files = [];
  try {
    for (const [index, code] of probes.entries()) {
      const file = dir + "/" + index + "-" + id;
      writeFileSync(file, code, { flag: "wx" });
      files.push(file);
    }
    const result = spawnSync("fallow", ["architecture", "--fail-on-findings"], {
      encoding: "utf8",
    });
    const output = result.stdout + result.stderr;
    const allowed = dir.endsWith("repositories");
    if (
      allowed
        ? result.status !== 0
        : result.status === 0 || files.some((file) => !output.includes(file))
    ) {
      throw new Error("Unexpected database boundary in " + dir + "\n" + output);
    }
  } finally {
    for (const file of files) {
      unlinkSync(file);
    }
  }
}

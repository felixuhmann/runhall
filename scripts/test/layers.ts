// Fails when something is used by nobody, or when an import goes against the layers.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";

// The zones of fallow cannot say that a feature has only these folders.
const features = "apps/web/src/features";
const placed = /^[^/]+\/(?:screens|components|hooks|parts|api|model)\//u;
const strays = execFileSync("git", ["ls-files", "-coz", "--exclude-standard", features], {
  encoding: "utf8",
})
  .split("\0")
  .filter((file) => file && !placed.test(file.slice(features.length + 1)));
if (strays.length > 0) {
  throw new Error("Not in a folder that a feature can have:\n" + strays.join("\n"));
}

const baseline = ".fallow-baseline.json";
const { status } = spawnSync(
  "fallow",
  [
    "--only-analyses=dead-code,architecture",
    "--baseline=" + baseline,
    "--fail-on-stale-baseline",
    "--fail-on-findings",
  ],
  { stdio: "inherit" },
);
// Fallow cannot tell a new entry from one whose file moved, so a review looks at the number.
const { dead_code: known } = z
  .object({ dead_code: z.object({ boundary_violations: z.array(z.string()) }) })
  .parse(JSON.parse(readFileSync(baseline, "utf8")));
console.log(`${known.boundary_violations.length} imports still break a layer, see ${baseline}`);
process.exitCode = status ?? 1;

// Fails when something is used by nobody, or when an import goes against the layers.
import { execFileSync, spawnSync } from "node:child_process";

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

const { status } = spawnSync(
  "fallow",
  ["--only-analyses=dead-code,architecture", "--fail-on-findings"],
  { stdio: "inherit" },
);
process.exitCode = status ?? 1;

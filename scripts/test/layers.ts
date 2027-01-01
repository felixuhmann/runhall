// Fails when something is used by nobody or is there twice, when an import goes against the layers, or
// when a function is hard to read.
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

// Alone, health says only what fails. Beside the others it also gives advice, which fills the screen.
const passes = [
  ["--only-analyses=dead-code,architecture,duplication"],
  ["health", "--complexity"],
].map(
  (args) => spawnSync("fallow", [...args, "--fail-on-findings"], { stdio: "inherit" }).status === 0,
);
process.exitCode = passes.every(Boolean) ? 0 : 1;

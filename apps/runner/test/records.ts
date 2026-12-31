import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";

// Takes the place of Claude Code or Codex. Saves how it was started and the first thing that it was
// told into its home folder, and ends.
const { HOME = "", ...env } = process.env;
if (process.argv.includes("--version")) {
  console.info("99.0.0");
} else {
  createInterface({ input: process.stdin }).once("line", (told) => {
    const args = process.argv.slice(2);
    writeFileSync(
      resolve(HOME, "started.json"),
      JSON.stringify({ args, env: { HOME, ...env }, cwd: process.cwd(), told }),
    );
    process.exit(1);
  });
}

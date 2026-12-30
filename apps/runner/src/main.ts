#!/usr/bin/env node
import { runCommand } from "./cli.ts";

// A person in a terminal can do nothing about what Node thinks of its own SQLite.
process.removeAllListeners("warning");

/** The first one with SQLite. */
const NODE = "22.13";

const say = (line: string) => {
  process.stdout.write(line + "\n");
};

/** Aborts when someone or the service ends this. */
function stopped(): AbortSignal {
  const stop = new AbortController();
  // `npx` passes Ctrl-C on, so it comes twice, and the second one may not end the cleaning up.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      stop.abort();
    });
  }
  return stop.signal;
}

async function main(): Promise<number> {
  if (process.versions.node.localeCompare(NODE, "en", { numeric: true }) < 0) {
    throw new Error(`Runhall needs Node ${NODE} or newer. This is ${process.versions.node}.`);
  }
  return runCommand(process.argv.slice(2), { program: import.meta.filename, say, stopped });
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write((error instanceof Error ? error.message : "Something failed") + "\n");
    process.exitCode = 1;
  },
);

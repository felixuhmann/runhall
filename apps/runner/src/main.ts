#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { claude } from "./claude.ts";
import { connect, readOrigin } from "./connect.ts";
import { thisHost } from "./host.ts";
import { keepRunning, run, versionOf } from "./run.ts";
import { install } from "./service.ts";

const say = (line: string) => {
  process.stdout.write(line + "\n");
};

async function main(): Promise<number> {
  if (Number.parseInt(process.versions.node, 10) < 22) {
    throw new Error("Runhall needs Node 22 or newer. This is " + process.versions.node + ".");
  }
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { name: { type: "string" }, foreground: { type: "boolean", default: false } },
  });
  const [command, target] = positionals;
  if (!target || (command !== "connect" && command !== "run")) {
    throw new Error("Use the command from Your devices in Runhall.");
  }
  const stop = new AbortController();
  // `npx` passes Ctrl-C on, so it comes twice, and the second one may not end the cleaning up.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      stop.abort();
    });
  }
  const { signal } = stop;
  const host = thisHost();
  const program = await readFile(import.meta.filename);
  if (command === "run") {
    return run(host, target, versionOf(program), {
      say,
      signal,
      harnesses: [claude(host, target)],
    });
  }
  const { foreground, name } = values;
  const origin = readOrigin(target);
  try {
    const { folder, workspace, person } = await connect(host, {
      origin,
      name,
      program,
      opensBrowser: !foreground,
      say,
      signal,
    });
    say(`Connected to ${workspace} as ${person}.`);
    say("To undo this, press Disconnect in Your devices.");
    if (!foreground && (await install(host, folder, say))) {
      say("It starts by itself whenever you log in. You can close this window.");
      return 0;
    }
    say("Keep this window open.");
    await keepRunning(host, folder, signal);
    return 0;
  } catch (error) {
    if (signal.aborted) {
      return 130;
    }
    throw error;
  }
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

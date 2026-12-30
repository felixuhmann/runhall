#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { signInTo } from "./chatgpt/server.ts";
import { tokenFor } from "./chatgpt/login.ts";
import { claude } from "./harnesses/claude/index.ts";
import { codex } from "./harnesses/codex/index.ts";
import { connect, readOrigin } from "./connection/pairing.ts";
import { thisHost } from "./system/host.ts";
import { keepRunning, run, versionOf } from "./commands/run.ts";
import { install } from "./device/autostart.ts";

const say = (line: string) => {
  process.stdout.write(line + "\n");
};

// A person in a terminal can do nothing about what Node thinks of its own SQLite.
process.removeAllListeners("warning");

/** The first one with SQLite. */
const NODE = "22.13";

async function main(): Promise<number> {
  if (process.versions.node.localeCompare(NODE, "en", { numeric: true }) < 0) {
    throw new Error(`Runhall needs Node ${NODE} or newer. This is ${process.versions.node}.`);
  }
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { name: { type: "string" }, foreground: { type: "boolean", default: false } },
  });
  const [command = "", target, turn, account] = positionals;
  if (!target || !["connect", "run", "chatgpt", "token"].includes(command)) {
    throw new Error("Use the command from Your devices in Runhall.");
  }
  // Codex runs this. It keeps what is printed to itself.
  if (command === "token") {
    const token = turn && account && (await tokenFor(target, turn, account));
    if (token) {
      say(token);
    }
    return token ? 0 : 1;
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
  if (command === "chatgpt") {
    await signInTo(host, target, { say, signal });
    return 0;
  }
  const program = await readFile(import.meta.filename);
  if (command === "run") {
    return run(host, target, versionOf(program), {
      say,
      signal,
      harnesses: [claude(host, target), codex(host, target)],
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

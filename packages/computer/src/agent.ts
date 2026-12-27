import { execFile, spawn } from "node:child_process";
import type { StdioOptions } from "node:child_process";
import { chownSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

export const HOME = "/home/agent";
const AGENT = 1000;

/** Built from nothing, so that no key of the control server gets into a program of the agent. */
const environment = {
  HOME,
  USER: "agent",
  PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  LANG: "C.UTF-8",
  DISPLAY: ":1",
  TERM: "dumb",
  PAGER: "cat",
  GIT_TERMINAL_PROMPT: "0",
};

const become = ["--reuid=agent", "--regid=agent", "--init-groups"];

/** Starts a program as the user `agent` in a session of its own. */
export function spawnAsAgent(
  program: Array<string>,
  options: { cwd?: string; stdio?: StdioOptions; mark?: string } = {},
) {
  return spawn("setpriv", [...become, ...program], {
    cwd: options.cwd ?? HOME,
    stdio: options.stdio ?? "ignore",
    env: options.mark ? { ...environment, RUNHALL_COMMAND: options.mark } : environment,
    detached: true,
  });
}

const execute = promisify(execFile);

/** Runs a short program as the user `agent` and returns what it printed. */
export async function askAsAgent(program: Array<string>) {
  const options = { cwd: HOME, env: environment, timeout: 10_000 };
  return (await execute("setpriv", [...become, ...program], options)).stdout;
}

export const atHome = (path: string) => resolve(HOME, path);

/** Creates a folder and those above it, all owned by the agent. */
export function makeFolder(path: string) {
  const first = mkdirSync(path, { recursive: true });
  for (let folder = path; first && folder.startsWith(first); folder = dirname(folder)) {
    giveToAgent(folder);
  }
}

export const giveToAgent = (path: string) => chownSync(path, AGENT, AGENT);

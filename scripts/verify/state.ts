// What the commands share: where a run keeps its files, what is running, and how to ask about it.
import { execFileSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

export const DATABASE = "runhall_test_verify";
export const folder = resolve(".local/verify");
export const evidence = resolve(folder, "evidence");
export const runners = resolve(folder, "runners");
const stateFile = resolve(folder, "instance.json");
export const log = resolve(folder, "app.log");
export const browserConfig = resolve(folder, "browser.json");

export const say = (text: string) => process.stdout.write(text + "\n");

/** What a program prints, or nothing if it fails. */
export const quiet = (command: string, args: Array<string>) => {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};
export const lines = (text: string) => text.split("\n").filter(Boolean);

const instance = z.object({
  pid: z.number(),
  modelPid: z.number(),
  gitHubPid: z.number(),
  runnerPids: z.array(z.number()),
  baseUrl: z.string(),
  webPort: z.number(),
  apiPort: z.number(),
  modelUrl: z.string(),
  gitHubUrl: z.string(),
});
export type Instance = z.infer<typeof instance>;

export const saved = () =>
  existsSync(stateFile) ? instance.parse(JSON.parse(readFileSync(stateFile, "utf8"))) : null;

export const save = (running: Instance) => writeFileSync(stateFile, JSON.stringify(running));

export const forget = () => rmSync(stateFile, { force: true });

export function requireInstance() {
  const running = saved();
  if (!running) {
    throw new Error("Nothing is running here. Run up first.");
  }
  return running;
}

/** The process that `up` started and everything below it. Turbo gives its tasks other groups. */
export function processTree(root: number) {
  const parents = lines(quiet("ps", ["-A", "-o", "pid=,ppid="])).map((line) => {
    const [pid = 0, parent = 0] = line.trim().split(/\s+/u).map(Number);
    return [pid, parent] as const;
  });
  const tree = parents.filter(([pid]) => pid === root).map(([pid]) => pid);
  for (const parent of tree) {
    tree.push(...parents.filter(([, ppid]) => ppid === parent).map(([pid]) => pid));
  }
  return tree;
}

export const isAlive = (pid: number) => processTree(pid).length > 0;

/** Fails if the program could not start. */
export function pidOf({ pid }: ChildProcess) {
  if (pid === undefined) {
    throw new Error("A program did not start");
  }
  return pid;
}

export async function status(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return { code: response.status, body: await response.text() };
  } catch {
    return { code: 0, body: "" };
  }
}

import { spawn } from "node:child_process";
import type { Host } from "./host.ts";

/** Each ends when this process does, whatever ends it. The second one reads from it until then. */
const commands = {
  macos: ["caffeinate", "-i", "-w", String(process.pid)],
  linux: ["systemd-inhibit", "--what=idle:sleep", "--who=Runhall", "--why=An agent works", "cat"],
} as const satisfies Record<Host["platform"], ReadonlyArray<string>>;

/** Keeps the computer from falling asleep until the answer is called. A closed lid still does it. */
export function stayAwake(platform: Host["platform"]): () => void {
  const [command, ...args] = commands[platform];
  const child = spawn(command, args, { stdio: ["pipe", "ignore", "ignore"] });
  // Without the program, the computer sleeps when it wants to.
  child.on("error", () => undefined);
  child.stdin.on("error", () => undefined);
  return () => {
    child.stdin.end();
    child.kill();
  };
}

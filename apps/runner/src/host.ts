import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, resolve } from "node:path";

/** What the runner touches on the computer it runs on. Tests bring another one. */
export interface Host {
  platform: "macos" | "linux";
  home: string;
  /** Where the runner keeps its own files. */
  data: string;
  uid: number;
  /** The Node that runs this now. The service uses the same. */
  node: string;
  /** Where programs are found in this terminal. A service would know fewer places. */
  path: string;
  /** Where the coding tools of the person can be. A service looks here too. */
  programs: Array<string>;
  env: NodeJS.ProcessEnv;
  hasDesktop: boolean;
  /** Answers null when the program failed or is not there. */
  run: (command: string, args: Array<string>) => Promise<string | null>;
}

export function thisHost(): Host {
  const { env, platform } = process;
  if (platform !== "darwin" && platform !== "linux") {
    throw new Error("Runhall runs on macOS and Linux.");
  }
  const isRemote = Boolean(env.SSH_CONNECTION);
  return {
    platform: platform === "darwin" ? "macos" : "linux",
    home: homedir(),
    data: resolve(env.RUNHALL_HOME ?? resolve(homedir(), ".runhall")),
    uid: process.getuid?.() ?? 0,
    node: process.execPath,
    path: env.PATH ?? "",
    programs: [
      ...(env.PATH ?? "").split(delimiter).filter(Boolean),
      resolve(homedir(), ".local/bin"),
      resolve(homedir(), ".claude/local"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ],
    env,
    hasDesktop: !isRemote && (platform === "darwin" || Boolean(env.DISPLAY ?? env.WAYLAND_DISPLAY)),
    run: (command, args) =>
      new Promise((done) => {
        execFile(command, args, { timeout: 30_000 }, (error, output) => {
          done(error ? null : output);
        });
      }),
  };
}

import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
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
  /** Where one signs in to ChatGPT, and where its plan can be used. */
  chatGpt: { auth: string; api: string };
  /** Answers null when the program failed or is not there. `more` adds to its environment. */
  run: (command: string, args: Array<string>, more?: NodeJS.ProcessEnv) => Promise<string | null>;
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
    chatGpt: { auth: "https://auth.openai.com", api: "https://api.openai.com/v1" },
    run: (command, args, more) =>
      new Promise((done) => {
        execFile(command, args, { timeout: 30_000, env: { ...env, ...more } }, (error, output) => {
          done(error ? null : output);
        });
      }),
  };
}

/** A program that the person installed. Null when it is not there. */
export async function findProgram({ programs }: Host, name: string): Promise<string | null> {
  for (const folder of programs) {
    const program = resolve(folder, name);
    if (
      await access(program, constants.X_OK).then(
        () => true,
        () => false,
      )
    ) {
      return program;
    }
  }
  return null;
}

/** Nobody has to be there to see it, so the address is in the terminal too. */
export const openInBrowser = ({ hasDesktop, platform, run }: Host, link: string) => {
  if (hasDesktop) {
    void run(platform === "macos" ? "open" : "xdg-open", [link]);
  }
};

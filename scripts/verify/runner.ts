import { spawn } from "node:child_process";
import { mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isAlive, pidOf, processTree, requireInstance, runners, save, say } from "./state.ts";

/** What a computer with the scripted coding tool offers. */
const SCRIPTED = "follows,learner,scribe,slow-researcher,steps-4,teammate";
const OFFER = { acts: [{ write: "offer.txt", content: "Nine euros\npassword=hunter2000" }] };
/** What the model of the computer with Codex answers, one after the other. */
const CODEX = [
  OFFER,
  { text: "The offer waits for you." },
  OFFER,
  { text: "The offer is written." },
  { refuses: "limit" },
  { text: "Here I am again." },
];

/** What closing and opening the lid does to a runner. */
const lids: Record<string, NodeJS.Signals | undefined> = {
  "--sleep": "SIGSTOP",
  "--wake": "SIGCONT",
};

const hasLink = (output: string) => readFileSync(output, "utf8").includes("Open ");

/**
 * Runs the command from Your devices as a computer of its own, which touches nothing else on this one.
 * With `--scripted` it is a computer whose coding tool follows a script, and with `--codex` one with the
 * real Codex and a stand-in for OpenAI. `--sign-in <device>` signs that one in to it. `--sleep` freezes
 * a computer as a closed lid does, until `--wake`. Without a command it prints what it said since.
 */
export async function runner(name: string, command = "", device = "") {
  const instance = requireInstance();
  const home = resolve(runners, name);
  const said = resolve(home, "output.log");
  const output = command === "--sign-in" ? resolve(home, "sign-in.log") : said;
  const pidFile = resolve(home, "pid");
  const lid = lids[command];
  if (lid) {
    for (const pid of processTree(Number(readFileSync(pidFile, "utf8")))) {
      process.kill(pid, lid);
    }
  } else if (command) {
    mkdirSync(home, { recursive: true });
    const own = ["node", "apps/runner/test/main.ts"];
    const [, openAi = ""] =
      command === "--sign-in" ? (/OpenAI (\S+)/u.exec(readFileSync(said, "utf8")) ?? []) : [];
    const file = openSync(output, "w");
    const known: Record<string, Array<string> | undefined> = {
      "--scripted": [...own, instance.baseUrl, "--url", instance.modelUrl, "--models", SCRIPTED],
      "--codex": [...own, instance.baseUrl, "--codex", JSON.stringify(CODEX)],
      "--sign-in": [...own, "chatgpt", device, "--openai", openAi],
    };
    const [program = "", ...rest] = known[command] ?? command.split(" ");
    const child = spawn(program, [...rest, "--foreground", "--name", name], {
      detached: true,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        RUNHALL_HOME: resolve(home, "runhall"),
        npm_config_cache: resolve(home, "npm"),
        npm_config_update_notifier: "false",
      },
      stdio: ["ignore", file, file],
    });
    child.unref();
    const pid = pidOf(child);
    if (output === said) {
      writeFileSync(pidFile, String(pid));
    }
    save({ ...instance, runnerPids: [...instance.runnerPids, pid] });
    for (let tries = 0; tries < 120 && isAlive(pid) && !hasLink(output); tries += 1) {
      await sleep(250);
    }
  }
  say(readFileSync(output, "utf8"));
}

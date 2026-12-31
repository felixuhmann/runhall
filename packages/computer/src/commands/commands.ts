import { execFile } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { constants } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { atHome, giveToAgent, HOME, makeFolder, spawnAsAgent } from "../agent.ts";
import { COMMAND_MEMORY_MS, commandState } from "../contract.ts";
import type { Command, CommandOutput, CommandState, NewCommand } from "../contract.ts";
import { Problem } from "../problem.ts";
import { openOutput } from "./output.ts";

/**
 * In the home folder, so that a command is known after sleep and after an update of the image. The log
 * is created before the command starts. A log without a result that can be read and without a running
 * command therefore belongs to a command that was cut off. Each run has a folder.
 */
const RUNS = join(HOME, ".runhall/runs");
/** Outside the home folder, so that a new image runs the setup again. */
const SETUP_DONE = "/var/lib/runhall/setup-done";
const SETUP = { run: "setup", id: "setup" };

const PART = 64 * 1024;
const HOUR = 60 * 60 * 1000;

type Name = { run: string; id: string };
type Reason = Extract<CommandState, { state: "stopped" }>["because"];
type Running = {
  startedAt: number;
  limit: number;
  stopped: Reason | null;
  /** Ends the shell, or the wait for the setup before it. */
  end: () => void;
  ended: Promise<void>;
};

/** A command is in here from the request until its result is written. */
const running = new Map<string, Running>();

/** Results that a full disk did not take. */
const unsaved = new Map<string, CommandState>();

/** Marks of runs and commands that were stopped. A request to start one can arrive after its stop. */
const stopped = new Set<string>();

export const isStopped = (run: string) => stopped.has(run);

export const runningCommands = () => running.size;

const markOf = ({ run, id }: Name) => run + "." + id;
const logOf = ({ run, id }: Name) => join(RUNS, run, id + ".log");
const resultOf = ({ run, id }: Name) => join(RUNS, run, id + ".json");

function stateOf(name: Name): CommandState | null {
  if (running.has(markOf(name))) {
    return { state: "running" };
  }
  const lost = unsaved.get(markOf(name));
  if (lost) {
    return lost;
  }
  if (!existsSync(resultOf(name))) {
    return existsSync(logOf(name)) ? { state: "interrupted" } : null;
  }
  try {
    return commandState.parse(JSON.parse(readFileSync(resultOf(name), "utf8")));
  } catch {
    return { state: "interrupted" };
  }
}

/** The command itself may have removed the folder. */
function writeResult(name: Name, state: CommandState) {
  const part = resultOf(name) + ".part";
  makeFolder(join(RUNS, name.run));
  writeFileSync(part, JSON.stringify(state));
  renameSync(part, resultOf(name));
}

function known(name: Name): Command {
  const state = stateOf(name);
  if (!state) {
    throw new Problem("not_found", "There is no command with this ID.");
  }
  return { state, log: logOf(name) };
}

/** What a failed setup printed last. The next command shows it. */
let setupFailure = "";
let setup = Promise.resolve();

export function startCommand(name: Name, command: NewCommand) {
  if (!stateOf(name)) {
    void begin(name, command, { after: setup, limit: 6 * HOUR });
  }
  return known(name);
}

/** Runs `~/setup.sh` once in each container. Commands wait for it, and go on without it if it fails. */
export function runSetup() {
  setup = setUp().catch(console.error);
}

async function setUp() {
  if (existsSync(SETUP_DONE) || !existsSync(join(HOME, "setup.sh"))) {
    return;
  }
  rmSync(resultOf(SETUP), { force: true });
  const command = { command: "bash ~/setup.sh", folder: HOME };
  await begin(SETUP, command, { after: Promise.resolve(), limit: HOUR / 4 });
  const state = stateOf(SETUP);
  if (state?.state === "ended" && state.exitCode === 0) {
    writeFileSync(SETUP_DONE, "");
    return;
  }
  const end = readPart(logOf(SETUP), -2000, false).output;
  setupFailure = "~/setup.sh failed and runs again after the next sleep. It ended with:\n" + end;
}

function begin(
  name: Name,
  { command, folder }: NewCommand,
  options: { after: Promise<void>; limit: number },
) {
  makeFolder(RUNS);
  removeOldRuns();
  makeFolder(join(RUNS, name.run));
  const mark = markOf(name);
  const log = logOf(name);
  writeFileSync(log, "");
  giveToAgent(log);
  const waiting = Promise.withResolvers<void>();
  let shell: ChildProcess | null = null;
  const entry: Running = {
    startedAt: Date.now(),
    limit: options.limit,
    stopped: stopped.has(name.run) || stopped.has(mark) ? "asked" : null,
    end: () => {
      waiting.resolve();
      shell?.kill("SIGKILL");
    },
    ended: Promise.race([options.after, waiting.promise])
      .then(async () => {
        if (entry.stopped) {
          return 0;
        }
        if (setupFailure) {
          appendFileSync(log, setupFailure + "\n\n");
          setupFailure = "";
        }
        makeFolder(atHome(folder));
        const output = openOutput(log, (because) => {
          end(mark, true, because).catch(console.error);
        });
        shell = spawnAsAgent(["bash", "-lc", command], {
          cwd: atHome(folder),
          stdio: ["ignore", output.input, output.input],
          mark,
        });
        closeSync(output.input);
        const exitCode = await exitCodeOf(shell);
        output.drain();
        return exitCode;
      })
      .catch((error: unknown) => {
        appendFileSync(log, String(error) + "\n");
        return 126;
      })
      .then((exitCode) => {
        const milliseconds = Date.now() - entry.startedAt;
        const state: CommandState = entry.stopped
          ? { state: "stopped", because: entry.stopped, milliseconds }
          : { state: "ended", exitCode, milliseconds };
        unsaved.set(mark, state);
        writeResult(name, state);
        unsaved.delete(mark);
      })
      .catch(console.error)
      .finally(() => running.delete(mark)),
  };
  running.set(mark, entry);
  return entry.ended;
}

const exitCodeOf = (shell: ChildProcess) =>
  new Promise<number>((resolve, reject) => {
    shell
      .on("error", reject)
      .on("exit", (code, signal) =>
        resolve(code ?? 128 + (signal ? constants.signals[signal] : 0)),
      );
  });

export async function readOutput(name: Name, after: number, wait: number): Promise<CommandOutput> {
  const until = Date.now() + wait * 1000;
  for (;;) {
    // The state comes first. Output that arrives in between is then read by the next request.
    const command = known(name);
    const part = readPart(command.log, after, command.state.state === "running");
    if (part.output || command.state.state !== "running" || Date.now() >= until) {
      return { ...command, ...part };
    }
    await sleep(50);
  }
}

function readPart(log: string, after: number, mayGrow: boolean) {
  let size = statSync(log, { throwIfNoEntry: false })?.size;
  if (size === undefined) {
    return { output: "", next: 0, size: 0 };
  }
  let start = Math.min(after < 0 ? Math.max(0, size + after) : after, size);
  let bytes = Buffer.alloc(Math.min(PART, size - start));
  const file = openSync(log, "r");
  readSync(file, bytes, 0, bytes.length, start);
  closeSync(file);
  if (after < 0) {
    const first = bytes.findIndex(beginsCharacter);
    bytes = bytes.subarray(Math.max(0, first));
    start += Math.max(0, first);
  }
  // A last character that is not complete waits for its other bytes, as long as some can come.
  const isLastPart = start + bytes.length === size;
  const last = bytes.findLastIndex(beginsCharacter);
  if ((mayGrow || !isLastPart) && last >= 0 && bytes.toString("utf8", last) === "\uFFFD") {
    bytes = bytes.subarray(0, last);
    size = isLastPart ? start + last : size;
  }
  return { output: bytes.toString("utf8"), next: start + bytes.length, size };
}

const beginsCharacter = (byte: number) => (byte & 0xc0) !== 0x80;

/** Ends one command of a run, or everything the run left on the computer. */
export async function stopCommands(run: string, id: string | null) {
  stopped.add(id === null ? run : run + "." + id);
  await end(id === null ? run + "." : run + "." + id, id !== null, "asked");
}

async function end(mark: string, exactly: boolean, because: Reason) {
  const ending = [...running].filter(([key]) => (exactly ? key === mark : key.startsWith(mark)));
  for (const [, command] of ending) {
    command.stopped ??= because;
    command.end();
  }
  const entry = "^RUNHALL_COMMAND=" + mark.replaceAll(".", String.raw`\.`) + (exactly ? "$" : "");
  // A process can start another one between the search and the kill.
  for (let round = 0; (await killMarked(entry)) > 0; round += 1) {
    if (round === 5) {
      throw new Error("Processes of a stopped command are still running");
    }
  }
  await Promise.all(ending.map(([, command]) => command.ended));
}

const execute = promisify(execFile);

const killMarked = async (entry: string) =>
  Number((await execute("/opt/runhall/end-marked.sh", [entry])).stdout);

/** Called every second. */
export function enforceLimits() {
  for (const [mark, command] of running) {
    if (!command.stopped && Date.now() - command.startedAt > command.limit) {
      end(mark, true, "too_long").catch(console.error);
    }
  }
}

/** Keeps the last 50 runs and those that a repeated request may still ask for. */
function removeOldRuns() {
  const old = readdirSync(RUNS)
    .map((name) => ({ path: join(RUNS, name), changed: statSync(join(RUNS, name)).mtimeMs }))
    .toSorted((a, b) => b.changed - a.changed)
    .slice(50)
    .filter(({ changed }) => Date.now() - changed > COMMAND_MEMORY_MS);
  for (const { path } of old) {
    rmSync(path, { recursive: true });
  }
}

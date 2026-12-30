import { createHash, hkdfSync } from "node:crypto";
import { BlockList } from "node:net";
import type { NetworkInterfaceInfo } from "node:os";
import { stripVTControlCharacters } from "node:util";
import type { Command, CommandOutput, CommandState } from "@company/computer";
import type { defaultLimits } from "@company/computer/container";
import { commandOutcome, FILE_LIMIT, threadFile } from "@company/shared";
import type { AwaitedCommand, Change, CommandOutcome, ComputerProblem } from "@company/shared";
import { z } from "zod";

/** What the container, the volume and the network of a computer are called in Docker. */
export const dockerName = (id: string) => "runhall-" + id;

/** Marks everything of an installation in Docker. Its value is the ID of the computer. */
export const labelsOf = (dockerLabel: string, id: string) => ({
  "runhall.installation": dockerLabel,
  "runhall.computer": id,
});

/** The key of its control server. It is worked out each time, so nobody can read it anywhere. */
export const computerKey = (secret: string, id: string) =>
  Buffer.from(hkdfSync("sha256", secret, id, "runhall computer key", 32)).toString("hex");

/** A container whose fingerprint differs from this was made from something else, and is replaced. */
export const fingerprintOf = (options: object) =>
  createHash("sha256").update(JSON.stringify(options)).digest("hex");

/**
 * A small network of its own for each computer. Docker would hand out large ones and run out after
 * about 30. These addresses are reserved for tests of network devices, so nothing else uses them.
 * Another try gives another network, because two computers can come to the same one.
 */
export function subnetOf(id: string, attempt: number): string {
  const block = createHash("sha256").update(`${id} ${attempt}`).digest().readUInt16BE(0) >> 3;
  return `198.18.${block >> 5}.${(block & 31) << 3}/29`;
}

/** What the image closes by itself, in packages/computer/image/entrypoint.sh. */
const closed = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
] as const) {
  closed.addSubnet(address, prefix);
}

/**
 * The public addresses of this server, which a computer must not reach. The private ones are closed
 * anyway, and they change with every network in Docker, which would replace each container.
 */
export const publicAddresses = (
  interfaces: Record<string, Array<Pick<NetworkInterfaceInfo, "family" | "address">> | undefined>,
) =>
  Object.values(interfaces)
    .flatMap((addresses) => addresses ?? [])
    .flatMap(({ family, address }) =>
      family === "IPv4" && !closed.check(address) ? [address] : [],
    )
    .toSorted();

export interface ComputerOptions {
  /** The name of the image in Docker. */
  image: string;
  /** How many computers may be awake at once. */
  awake: number;
  limits: typeof defaultLimits;
  /** Milliseconds a computer waits for another one to fall asleep when too many are awake. */
  patience: number;
  /** Seconds without use after which one is sent to sleep for another that waits. */
  rest: number;
  /** Milliseconds that Docker gets to put one computer together, while all others wait. */
  turn: number;
}

/** What came of a command, as far as Runhall knows. */
export type CommandReport =
  | ({ kind: "known"; state: CommandState; output: string } & Pick<Command, "log">)
  /** The computer did not take the command, for a reason it wrote for the model. */
  | { kind: "refused"; message: string }
  /** It never arrived, because the computer did not wake up. */
  | { kind: "off"; problem: ComputerProblem }
  /** It was sent, and nobody can say what became of it. `problem` is why the computer is off. */
  | { kind: "unknown"; problem: ComputerProblem | null };

/** Characters, which have up to 4 bytes. One answer of a computer has 64 KB, so it holds the start. */
const HEAD = 10_000;
/** Characters, and the bytes that are read for them. Start and end never overlap. */
export const TAIL = 20_000;
/** The same while a command goes on, for the model and for the people who watch. */
export const LATEST = 2000;

type Part = Pick<CommandOutput, "output" | "next" | "size">;

/**
 * As a terminal shows it in the end: without colours, and only the last state of a progress bar.
 * Every output passes here, so no character that nobody can see gets any further.
 */
export const plain = (output: string) =>
  stripVTControlCharacters(output)
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r", line.length - 2) + 1))
    .join("\n")
    .replaceAll(/[^\P{Cc}\t\n]/gu, "");

/**
 * Shortens a long output. `start` is the log from its beginning and `end` its last bytes. Bytes that
 * are no text were replaced on the way, so only the offsets say how much was read.
 */
export function cutOutput(start: Part, end: Part): string {
  const isWhole = start.next === end.size;
  const first = plain(start.output);
  if (isWhole && first.length <= HEAD + TAIL) {
    return first;
  }
  const head = first.slice(0, HEAD).toWellFormed();
  const tail = (isWhole ? first : plain(end.output)).slice(-TAIL).toWellFormed();
  return `${head}\n... The middle of ${end.size} bytes is left out ...\n${tail}`;
}

const whyOff: Record<ComputerProblem, string> = {
  docker_away: "Your computer is off, because Docker does not answer on this server.",
  docker_slow:
    "Your computer is off, because Docker on this server took too long to start it. Try again later.",
  no_image: "Your computer is off, because its image is missing on this server.",
  too_many_awake:
    "Your computer is asleep, because as many computers are awake as this server allows. Try again later.",
  failed: "Your computer did not start, or it does not answer.",
  lost: "The files of your computer are gone, so it stays off. Only a person can start it with an empty home folder, in the settings of this agent under Computer. Tell them.",
};

const whyStopped = {
  asked: "The command was stopped.",
  too_much_output: "The command was stopped, because it wrote too much output.",
  too_long: "The command was stopped, because it ran for too long.",
  disk_full:
    "The command was stopped, because the disk is full. Delete files that you no longer need.",
};

function stateText(id: string, state: CommandState): string {
  switch (state.state) {
    case "running":
      return `The command is still running. Its ID is ${id}. Wait for it with check_command, or end it with stop_command.`;
    case "ended":
      return `Exit code ${state.exitCode}.`;
    case "stopped":
      return whyStopped[state.because];
    case "interrupted":
      return "The computer stopped while this command ran. Check what it did before you run it again.";
  }
}

export const whyOffText = (problem: ComputerProblem) => whyOff[problem];

/**
 * What a tool of the computer gives back. The model reads `said` and `output`. The rest is for the
 * people in the thread.
 */
const receipt = z.object({
  said: z.string(),
  output: z.string(),
  shown: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("command"),
      id: z.string(),
      command: z.string(),
      outcome: commandOutcome,
    }),
    z.object({ kind: z.literal("file"), file: threadFile }),
    z.object({ kind: z.literal("file_failed"), path: z.string() }),
  ]),
});
type Receipt = z.infer<typeof receipt>;

export const receiptIn = (output: unknown): Receipt | null =>
  receipt.safeParse(output).data ?? null;

export const changeIn = (output: unknown): Change | null => receiptIn(output)?.shown ?? null;

/** The part of a result that the model gets. */
export function toldOf(output: z.core.util.JSONType): z.core.util.JSONType {
  const found = receiptIn(output);
  return found ? [found.said, found.output].filter(Boolean).join("\n\n") : output;
}

function saidOf(id: string, report: CommandReport): string {
  switch (report.kind) {
    case "known": {
      const { state, output, log } = report;
      const start = stateText(id, state);
      if (output === "") {
        return `${start} It wrote no output${state.state === "running" ? " yet" : ""}.`;
      }
      return state.state === "running"
        ? `${start} This is the end of its output so far.`
        : `${start} Its full output is in ${log}.`;
    }
    case "refused":
      return report.message;
    case "off":
      return `${whyOffText(report.problem)} The command did not run.`;
    case "unknown":
      return `${report.problem ? whyOffText(report.problem) : "The computer has no answer."} The command was sent, and what came of it is unknown. It may have run. Check what it did before you run it again.`;
  }
}

export function outcomeOf(state: CommandState): CommandOutcome {
  switch (state.state) {
    case "running":
      return { kind: "running" };
    case "ended":
      return { kind: "ended", exitCode: state.exitCode };
    case "stopped":
      return { kind: "stopped", because: state.because };
    case "interrupted":
      return { kind: "unknown", problem: null };
  }
}

function shownOf(report: CommandReport): CommandOutcome {
  switch (report.kind) {
    case "known":
      return outcomeOf(report.state);
    case "refused":
      return { kind: "not_run", problem: null };
    case "off":
      return { kind: "not_run", problem: report.problem };
    case "unknown":
      return { kind: "unknown", problem: report.problem };
  }
}

export const commandReceipt = (
  { id, command }: { id: string; command: string },
  report: CommandReport,
): Receipt => ({
  said: saidOf(id, report),
  output: report.kind === "known" ? report.output : "",
  shown: { kind: "command", id, command, outcome: shownOf(report) },
});

/** Stop ends the command that a run waits for, unless its computer was not even awake. */
export const stoppedReceipt = ({ id, command, output, isWaiting }: AwaitedCommand): Receipt => ({
  said: isWaiting ? "The command did not run." : whyStopped.asked,
  output,
  shown: {
    kind: "command",
    id,
    command,
    outcome: isWaiting ? { kind: "not_run", problem: null } : { kind: "stopped", because: "asked" },
  },
});

export const fileReceipt = (file: z.infer<typeof threadFile>): Receipt => ({
  said: `Attached as ${file.name}. People see it below your answer.`,
  output: "",
  shown: { kind: "file", file },
});

export const fileRefusal = (path: string, said: string): Receipt => ({
  said,
  output: "",
  shown: { kind: "file_failed", path },
});

/** How the model names a command: the step that ran it, and which call of that step it was. */
export const commandId = ({ step, call }: { step: number; call: number }) => `${step}-${call}`;
export function readCommandId(id: string): { step: number; call: number } | null {
  const [step, call] = (/^(\d{1,9})-(\d{1,9})$/u.exec(id) ?? []).slice(1).map(Number);
  return step && call ? { step, call } : null;
}

/** The longest that one call waits. */
export const WAIT = 600;
export const wait = z.int().min(0).max(WAIT).default(120);
/** A person who allows a call sees every character of it, in the order it has. */
export const visible = /^(?:[^\p{Cc}\p{Cf}\p{Cs}]|[\t\n])*$/u;
export const filePath = z.string().min(1).max(4000).regex(visible);
/** Those that go to another agent with one message. */
export const handedOver = z.array(filePath).max(FILE_LIMIT).default([]);
export const runInput = z.object({
  command: z.string().min(1).max(100_000).regex(visible),
  wait,
});

/** Where a command went, as it was written down before it was sent. */
export const destination = z.object({ computerId: z.uuid(), home: z.iso.datetime() });

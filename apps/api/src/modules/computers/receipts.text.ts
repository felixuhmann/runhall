import { stripVTControlCharacters } from "node:util";
import type { Command, CommandOutput, CommandState } from "@company/computer";
import { commandOutcome, threadFile } from "@company/shared";
import type { AwaitedCommand, Change, CommandOutcome, ComputerProblem } from "@company/shared";
import { z } from "zod";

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

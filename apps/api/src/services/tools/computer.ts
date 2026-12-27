import { createHash } from "node:crypto";
import { z } from "zod";
import {
  commandId,
  commandReceipt,
  destination,
  fileReceipt,
  readCommandId,
} from "../../domain/computer.ts";
import type { CommandReport } from "../../domain/computer.ts";
import { hostOf } from "../computer-host.ts";
import type { AgentThread, Host } from "../computer-host.ts";
import { checkCommand, runCommand, stopCommand } from "../computer-work.ts";
import type { CommandKey } from "../computer-work.ts";
import { attachFile } from "../files.ts";
import { enterAs } from "../gate.ts";
import { outside } from "./tool.ts";
import type { Dispatch, Outcome, RunContext } from "./tool.ts";

const offered = ({ agentId, runtime }: RunContext) =>
  agentId !== null && runtime.computers !== null;

/** Only a worker with Docker makes these calls, and only for an agent. */
function placeIn({ runtime, reader, job, agentId }: RunContext): {
  host: Host;
  thread: AgentThread;
} {
  const host = hostOf(runtime);
  if (!host || !agentId) {
    throw new Error("This worker has no Docker");
  }
  const { workspaceId, conversationId } = job;
  return { host, thread: { workspaceId, conversationId, agentId, reader } };
}

/** The longest that one call waits. */
const WAIT = 600;
const wait = z.int().min(0).max(WAIT).default(120);

const watching = (context: Dispatch, id: string, command: string) => (output: string) =>
  context.show({ id, command, output, isWaiting: false });

const outcomeOf = (id: string, command: string, report: CommandReport | null): Outcome | null =>
  report && {
    output: commandReceipt({ id, command }, report),
    isDone: report.kind === "known" || report.kind === "unknown",
  };

/** Works on a command that this thread sent earlier. */
async function withCommand(
  context: Dispatch,
  id: string,
  work: (
    place: ReturnType<typeof placeIn>,
    key: CommandKey,
    watch: ReturnType<typeof watching>,
  ) => Promise<CommandReport | null>,
): Promise<Outcome | null> {
  const place = readCommandId(id);
  const { runtime, reader, job } = context;
  const found =
    place &&
    (await enterAs(runtime.database, job.workspaceId, reader, async ({ records: { runs } }) => {
      const call = await runs.callOf(job.conversationId, place);
      const sent = call && (await runs.sent(job.conversationId, { ...place, ...call }));
      return sent && destination.safeParse(sent.detail).success
        ? { runId: sent.runId, command: runInput.parse(call.input).command }
        : null;
    }));
  if (!found) {
    return { output: "This thread has sent no command with this ID.", isDone: false };
  }
  const { runId, command } = found;
  const key = { runId, id };
  return outcomeOf(id, command, await work(placeIn(context), key, watching(context, id, command)));
}

/** Repeating the call attaches the same file and no second one. */
function fileIdOf({ job, step, call }: Dispatch): string {
  const hash = createHash("sha256").update(`${job.conversationId} ${step} ${call}`).digest("hex");
  return z
    .uuid()
    .parse(
      [
        hash.slice(0, 8),
        hash.slice(8, 12),
        "8" + hash.slice(13, 16),
        "8" + hash.slice(17, 20),
        hash.slice(20, 32),
      ].join("-"),
    );
}

/** A person who allows a call sees every character of it, in the order it has. */
const visible = /^(?:[^\p{Cc}\p{Cf}\p{Cs}]|[\t\n])*$/u;
const runInput = z.object({
  command: z.string().min(1).max(100_000).regex(visible),
  wait,
});
const id = z.string();

/** What an agent does with its own computer. */
export const computerTools = {
  run_command: outside({
    offered,
    setting: {
      title: "Run commands",
      about: "Runs programs on its own computer and uses the internet.",
    },
    description: `Runs a bash command on your own computer as the user agent. sudo needs no password. It starts in this thread's folder. Nobody can answer a prompt, so pass flags such as -y, and start servers in the background with their output in a file. Returns the output and the exit code. After wait seconds (120 unless you say otherwise, ${WAIT} at most) you get its ID and the command goes on, for up to six hours.`,
    input: runInput,
    repeats: true,
    card: async (_, { command }) => ({
      title: "Run a command",
      content: { kind: "command", command },
    }),
    run: async (context, { command, wait: seconds }) => {
      const { host, thread } = placeIn(context);
      const id = commandId(context);
      const stopped = new AbortController();
      const onFull = async () => {
        if (!(await context.show({ id, command, output: "", isWaiting: true }))) {
          stopped.abort();
        }
      };
      const signal = AbortSignal.any([context.signal, stopped.signal]);
      try {
        const report = await runCommand(
          { ...host, onFull },
          thread,
          { id, command, seconds },
          { ...context, signal },
          watching(context, id, command),
        );
        return outcomeOf(id, command, report);
      } catch (error) {
        if (stopped.signal.aborted) {
          return null;
        }
        throw error;
      }
    },
  }),
  check_command: outside({
    offered,
    setting: null,
    card: null,
    description: `Waits up to wait seconds (120 unless you say otherwise, ${WAIT} at most) for a command that is still running, and returns its output.`,
    input: z.object({ id, wait }),
    run: (context, { id, wait: seconds }) =>
      withCommand(context, id, ({ host, thread }, key, watch) =>
        checkCommand(host, thread, key, seconds, context.signal, watch),
      ),
  }),
  stop_command: outside({
    offered,
    setting: null,
    card: null,
    description: "Ends a command and everything it started, and returns its output.",
    input: z.object({ id }),
    run: (context, { id }) =>
      withCommand(context, id, ({ host, thread }, key, watch) =>
        stopCommand(host, thread, key, context.signal, watch),
      ),
  }),
  attach_file: outside({
    offered,
    setting: {
      title: "Attach files",
      about: "Puts files from its computer below its answer.",
    },
    description:
      "Attaches a file from your computer to your answer, up to 25 MB. The path starts in your home folder or with /. Say in your answer what it is.",
    input: z.object({ path: z.string().min(1).max(4000).regex(visible) }),
    repeats: true,
    card: async (_, { path }) => ({
      title: "Attach a file",
      content: { kind: "fields", fields: [{ name: "File on its computer", value: path }] },
    }),
    run: async (context, { path }) => {
      const { host, thread } = placeIn(context);
      if (!(await context.markSent({ path }))) {
        return null;
      }
      const id = fileIdOf(context);
      const attached = await attachFile(host, thread, { id, path }, context.signal);
      return "file" in attached
        ? { output: fileReceipt(attached.file), isDone: true }
        : { output: attached.refused, isDone: false };
    },
  }),
};

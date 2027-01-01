import { setTimeout as sleep } from "node:timers/promises";
import { problemStatus } from "@company/computer";
import type { Runtime } from "../../app/runtime.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { Ending } from "../../platform/queue.ts";
import { skillFolder } from "../skills/loaded-skill.text.ts";
import { zipOf } from "../skills/versions.service.ts";
import type { Dispatch, Outcome } from "../tools/tool.ts";
import {
  commandIn,
  isNobody,
  isRefused,
  oldestCommand,
  pathOf,
  sendTo,
  refusalIn,
} from "./computer.client.ts";
import type { CommandKey } from "./computer.client.ts";
import type { Place } from "./computers.repository.ts";
import { destination, readCommandId, runInput } from "./computers.schemas.ts";
import { inputPath, threadFolder } from "./folders.rules.ts";
import { inThread, placeIn, placeOf } from "./host.service.ts";
import type { AgentThread, Host } from "./host.service.ts";
import { cutOutput, LATEST, plain, TAIL } from "./output.rules.ts";
import { reach, tries, tryAt } from "./reach.service.ts";
import { commandResult } from "./receipts.text.ts";
import type { CommandReport } from "./receipts.text.ts";
import { findLast, wake } from "./wake.service.ts";

/** Seconds that one request waits for a command. */
const WAIT_SECONDS = 20;
/** Milliseconds between two looks at a command that goes on. */
const LOOK_MS = 500;

type Report = Exclude<CommandReport, { kind: "known" }>;

/** Asks about a command that was sent. Only the computer and the home folder it went to know it. */
async function askAbout(
  host: Host,
  thread: AgentThread,
  key: CommandKey,
  method: "GET" | "DELETE",
  query: string,
  signal: AbortSignal,
): Promise<Response | Report> {
  const request = { method, path: `${pathOf(key)}?${query}` };
  const reached = await reach(host, placeOf(thread), request, signal);
  if ("off" in reached) {
    return { kind: "unknown", problem: reached.off };
  }
  const { answer } = reached;
  if (answer.status === problemStatus.not_found) {
    await answer.body?.cancel();
    return { kind: "unknown", problem: null };
  }
  return answer.ok ? answer : { kind: "refused", message: await refusalIn(answer) };
}

async function readOnce(
  host: Host,
  thread: AgentThread,
  key: CommandKey,
  query: string,
  signal: AbortSignal,
) {
  const answer = await askAbout(host, thread, key, "GET", query, signal);
  return "kind" in answer ? answer : commandIn(answer);
}

/** Shows the end of what a command wrote so far. Returns false once the run was lost. */
type Watch = (output: string) => Promise<boolean>;

/**
 * Waits up to this many seconds for the end of a command, and returns what it wrote until then. Null
 * when the run was stopped or has another worker by now.
 */
export async function followCommand(
  host: Host,
  thread: AgentThread,
  key: CommandKey,
  seconds: number,
  signal: AbortSignal,
  watch: Watch,
): Promise<CommandReport | null> {
  const deadline = Date.now() + seconds * 1000;
  const read = (query: string) => readOnce(host, thread, key, query, signal);
  let latest = await read(`after=-${LATEST}`);
  while (!("kind" in latest) && latest.state.state === "running") {
    const { state, log, output, size } = latest;
    const text = plain(output);
    if (!(await watch(text))) {
      return null;
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      return { kind: "known", state, log, output: text };
    }
    const next = await read(`after=${size}&wait=${Math.min(WAIT_SECONDS, left / 1000)}`);
    if (!("kind" in next) && next.state.state === "running") {
      // A command that never stops writing answers each request at once.
      await sleep(Math.min(LOOK_MS, left), undefined, { signal });
    }
    latest = await read(`after=-${LATEST}`);
  }
  if ("kind" in latest) {
    return latest;
  }
  const start = await read("after=0");
  const end = await read(`after=-${TAIL}`);
  if ("kind" in start) {
    return start;
  }
  if ("kind" in end) {
    return end;
  }
  const { state, log } = end;
  return { kind: "known", state, log, output: cutOutput(start, end) };
}

/** Sends a file or a folder that may be there already, and returns the home folder that has it. */
async function bring(
  host: Host,
  place: Place,
  path: string,
  bytes: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
): Promise<{ home: Date } | { failed: Report }> {
  const reached = await reach(host, place, { method: "PUT", path, bytes }, signal);
  if ("off" in reached) {
    return { failed: { kind: "off", problem: reached.off } };
  }
  const { answer, computer } = reached;
  if (!answer.ok && answer.status !== problemStatus.exists) {
    return { failed: { kind: "refused", message: await refusalIn(answer) } };
  }
  await answer.body?.cancel();
  return { home: computer.home };
}

/**
 * Puts the files that people sent in this thread and the skills that it loaded onto the computer,
 * once for each home folder. The agent can change its copy, so one that is there already is never
 * written again. Everything a command needs on the computer beforehand belongs here.
 */
async function bringInputs(
  host: Host,
  thread: AgentThread,
  signal: AbortSignal,
): Promise<Report | null> {
  const place = placeOf(thread);
  const computer = (await findLast(host, place)) ?? (await wake(host, place, signal));
  if ("problem" in computer) {
    return { kind: "off", problem: computer.problem };
  }
  const { conversationId } = thread;
  const folder = threadFolder(conversationId);
  const { files, skills } = await inThread(host.database, thread, async (records) => ({
    files: await records.files.uncopied(conversationId, computer.home),
    skills: await records.runSkills.uncopied(conversationId, computer.home),
  }));
  for (const file of files) {
    const bytes = await inThread(host.database, thread, (records) =>
      records.files.content(file.id),
    );
    if (!bytes) {
      continue;
    }
    const query = new URLSearchParams({ path: `${folder}/${inputPath(file)}`, overwrite: "false" });
    const brought = await bring(host, place, "/files?" + query.toString(), bytes, signal);
    if ("failed" in brought) {
      return brought.failed;
    }
    await inThread(host.database, thread, (records) =>
      records.files.setCopied(file.id, brought.home),
    );
  }
  for (const skill of skills) {
    const zip = await inThread(host.database, thread, (records) => zipOf({ records }, skill));
    const query = new URLSearchParams({ path: `${folder}/${skillFolder(skill)}` });
    const brought = await bring(host, place, "/folders?" + query.toString(), zip, signal);
    if ("failed" in brought) {
      return brought.failed;
    }
    await inThread(host.database, thread, (records) =>
      records.runSkills.setCopied(conversationId, skill, brought.home),
    );
  }
  return null;
}

/**
 * Runs a command in the folder of a thread and waits up to this many seconds for its end. A worker
 * that takes over gets where the last one `sent` it. The same computer never starts it twice, so the
 * command is sent again while it is sure to remember it, and otherwise nobody knows what it did. Null
 * when the run was stopped or has another worker by now.
 */
export async function sendCommand(
  host: Host,
  thread: AgentThread,
  { id, command, seconds }: { id: string; command: string; seconds: number },
  { job, sent, markSent, signal }: Pick<Dispatch, "job" | "sent" | "markSent" | "signal">,
  watch: Watch,
): Promise<CommandReport | null> {
  const key = { runId: sent?.runId ?? job.runId, id };
  let target = sent && { ...destination.parse(sent.detail), at: sent.at };
  // Waking the computer can take long.
  await watch("");
  const failed = sent ? null : await bringInputs(host, thread, signal);
  if (failed) {
    return failed;
  }
  const json = { command, folder: threadFolder(thread.conversationId) };
  const request = { method: "PUT", path: pathOf(key), json } as const;
  let isUnclear = sent !== null;
  for await (const computer of tries(host, placeOf(thread), signal)) {
    if ("problem" in computer) {
      return { kind: isUnclear ? "unknown" : "off", problem: computer.problem };
    }
    const here = { computerId: computer.id, home: computer.home.toISOString() };
    if (!target) {
      target = { ...here, at: new Date() };
      if (!(await markSent(here))) {
        return null;
      }
    } else if (
      target.computerId !== here.computerId ||
      target.home !== here.home ||
      target.at <= oldestCommand()
    ) {
      return { kind: "unknown", problem: null };
    } else if (!(await watch(""))) {
      // Someone stopped the run while the computer woke up again.
      return null;
    }
    const answer = await tryAt(host, computer, request, signal);
    if (typeof answer !== "string") {
      if (!answer.ok) {
        return { kind: "refused", message: await refusalIn(answer) };
      }
      await answer.body?.cancel();
      return followCommand(host, thread, key, seconds, signal, watch);
    }
    isUnclear ||= answer === "unclear";
  }
  return { kind: isUnclear ? "unknown" : "off", problem: "failed" };
}

/** Ends a command with everything it started, and returns what it wrote. */
export async function endCommand(
  host: Host,
  thread: AgentThread,
  key: CommandKey,
  signal: AbortSignal,
  watch: Watch,
): Promise<CommandReport | null> {
  const answer = await askAbout(host, thread, key, "DELETE", "", signal);
  return "kind" in answer ? answer : followCommand(host, thread, key, 0, signal, watch);
}

/** Shows people a command under way. */
export const watching = (context: Dispatch, id: string, command: string) => (output: string) =>
  context.show({ id, command, output, isWaiting: false });

/** Works on a command that this thread sent earlier. */
export async function withCommand(
  context: Dispatch,
  id: string,
  work: (
    place: ReturnType<typeof placeIn>,
    key: CommandKey,
    watch: ReturnType<typeof watching>,
  ) => Promise<CommandReport | null>,
): Promise<Outcome | null> {
  const { runtime, reader, job } = context;
  const found = await enterAs(runtime.database, job.workspaceId, reader, ({ records }) =>
    findCommand(records, job.conversationId, id),
  );
  if (!found) {
    return { output: "This thread has sent no command with this ID.", isDone: false };
  }
  const { runId, command } = found;
  const key = { runId, id };
  return commandResult(
    id,
    command,
    await work(placeIn(context), key, watching(context, id, command)),
  );
}

/** Milliseconds for a computer to end the commands of a run. */
const STOP_MS = 10_000;

/**
 * Ends every command of these runs, for good: one that arrives later does not start. A computer that
 * fell asleep in the meantime runs nothing.
 */
export async function endCommands(
  runtime: Runtime,
  { computerId, port, runIds }: Ending,
  signal: AbortSignal,
): Promise<void> {
  for (const runId of runIds) {
    try {
      const answer = await sendTo(runtime, { id: computerId, port }, "DELETE", "/runs/" + runId, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(STOP_MS)]),
      });
      await answer.body?.cancel();
      if (!answer.ok && !isNobody(answer)) {
        throw new Error("A computer did not end its commands");
      }
    } catch (error) {
      if (!isRefused(error)) {
        throw error;
      }
    }
  }
}

/** A command that this thread sent, by the name that the model gave it, and where it went. */
export async function findCommand(
  { events }: WorkspaceRecords,
  conversationId: string,
  id: string,
) {
  const place = readCommandId(id);
  const call = place && (await events.callOf(conversationId, place));
  const sent =
    place &&
    call?.toolName === "run_command" &&
    (await events.sent(conversationId, { ...place, toolCallId: call.toolCallId }));
  return sent
    ? {
        runId: sent.runId,
        at: sent.at,
        command: runInput.parse(call.input).command,
        target: destination.parse(sent.detail),
      }
    : null;
}

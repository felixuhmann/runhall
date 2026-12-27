import { setTimeout as sleep } from "node:timers/promises";
import {
  COMMAND_MEMORY_MS,
  commandOutput,
  problem as refusal,
  problemStatus,
} from "@company/computer";
import type { ComputerProblem } from "@company/shared";
import { cutOutput, destination, LATEST, plain, TAIL } from "../domain/computer.ts";
import type { CommandReport } from "../domain/computer.ts";
import { inputPath, threadFolder } from "../domain/file.ts";
import type { Place } from "../repositories/computer-records.ts";
import { isNobody, isRefused, sendTo } from "./computer-client.ts";
import { findLast, inThread, placeOf, wake } from "./computer-host.ts";
import type { AgentThread, Awake, Host } from "./computer-host.ts";
import type { Dispatch } from "./tools/tool.ts";

/** Seconds that one request waits for a command. */
const WAIT_SECONDS = 20;
const TRIES = 5;
/** Milliseconds between two looks at a command that goes on. */
const LOOK_MS = 500;
/** Milliseconds that the end of a command may take after Stop. */
const STOP_MS = 10_000;

interface Request {
  method: "GET" | "PUT" | "DELETE";
  path: string;
  json?: unknown;
  bytes?: Uint8Array<ArrayBuffer>;
}

type Report = Exclude<CommandReport, { kind: "known" }>;

type Reached =
  | { answer: Response; computer: Awake }
  /** `isUnclear` says that an earlier try may have arrived. */
  | { off: ComputerProblem; isUnclear: boolean };

/**
 * Sends something that may be repeated, as the contract of the computer says for each request. It goes
 * to where the computer was the last time, which is woken when nobody is there. An action on a page or
 * the screen never goes through here. `check` can refuse before each try.
 */
export function reach(
  host: Host,
  place: Place,
  request: Request,
  signal: AbortSignal,
): Promise<Reached>;
export function reach<Refusal>(
  host: Host,
  place: Place,
  request: Request,
  signal: AbortSignal,
  check: (computer: Awake) => Promise<Refusal | null>,
): Promise<Reached | { refusal: Refusal }>;
export async function reach<Refusal>(
  host: Host,
  place: Place,
  { method, path, ...body }: Request,
  signal: AbortSignal,
  check?: (computer: Awake) => Promise<Refusal | null>,
): Promise<Reached | { refusal: Refusal }> {
  let isUnclear = false;
  let last = await findLast(host, place);
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const computer = last ?? (await wake(host, place, signal));
    last = null;
    if ("problem" in computer) {
      return { off: computer.problem, isUnclear };
    }
    const refusal = await check?.(computer);
    if (refusal) {
      return { refusal };
    }
    try {
      const answer = await sendTo(host, computer, method, path, { ...body, signal });
      if (!isNobody(answer)) {
        return { answer, computer };
      }
      await answer.body?.cancel();
    } catch (error) {
      signal.throwIfAborted();
      isUnclear ||= !isRefused(error);
    }
  }
  return { off: "failed", isUnclear };
}

/** The words of a computer that refused something. */
export async function refusalIn(answer: Response): Promise<string> {
  const { data } = refusal.safeParse(await answer.json().catch(() => null));
  return data?.message ?? `The computer failed with error ${answer.status}.`;
}

/** The run that started a command, and the name that the model knows it by. */
export interface CommandKey {
  runId: string;
  id: string;
}

const pathOf = ({ runId, id }: CommandKey) => `/runs/${runId}/commands/${id}`;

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
  return "kind" in answer ? answer : commandOutput.parse(await answer.json());
}

/** Shows the end of what a command wrote so far. Returns false once the run was lost. */
type Watch = (output: string) => Promise<boolean>;

/**
 * Waits up to this many seconds for the end of a command, and returns what it wrote until then. After
 * Stop it waits a little longer, because the end is on its way. Null when another worker waits now.
 */
export async function checkCommand(
  host: Host,
  thread: AgentThread,
  key: CommandKey,
  seconds: number,
  signal: AbortSignal,
  watch: Watch,
): Promise<CommandReport | null> {
  let deadline = Date.now() + seconds * 1000;
  let isHeld = true;
  const read = (query: string) => readOnce(host, thread, key, query, signal);
  let latest = await read(`after=-${LATEST}`);
  while (!("kind" in latest) && latest.state.state === "running") {
    const { state, log, output, size } = latest;
    const text = plain(output);
    if (isHeld && !(await watch(text))) {
      isHeld = false;
      deadline = Math.min(deadline, Date.now() + STOP_MS);
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      return isHeld ? { kind: "known", state, log, output: text } : null;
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

/**
 * Puts what people sent in this thread onto the computer, once for each home folder. The agent can
 * change its copy, so one that is there already is never written again. Everything a command needs
 * on the computer beforehand belongs here, also the scripts of skills.
 */
async function bringFiles(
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
  const files = await inThread(host, thread, (records) =>
    records.files.uncopied(conversationId, computer.home),
  );
  for (const file of files) {
    const bytes = await inThread(host, thread, (records) => records.files.content(file.id));
    if (!bytes) {
      continue;
    }
    const path = `${threadFolder(conversationId)}/${inputPath(file)}`;
    const query = new URLSearchParams({ path, overwrite: "false" }).toString();
    const request = { method: "PUT", path: "/files?" + query, bytes } as const;
    const reached = await reach(host, place, request, signal);
    if ("off" in reached) {
      return { kind: "off", problem: reached.off };
    }
    const { answer, computer: it } = reached;
    if (!answer.ok && answer.status !== problemStatus.exists) {
      return { kind: "refused", message: await refusalIn(answer) };
    }
    await answer.body?.cancel();
    await inThread(host, thread, (records) => records.files.setCopied(file.id, it.home));
  }
  return null;
}

/**
 * Runs a command in the folder of a thread and waits up to this many seconds for its end. A worker
 * that takes over gets where the last one `sent` it. The same computer never starts it twice, so the
 * command is sent again while it is sure to remember it, and otherwise nobody knows what it did. Null
 * when the run was stopped or has another worker by now.
 */
export async function runCommand(
  host: Host,
  thread: AgentThread,
  { id, command, seconds }: { id: string; command: string; seconds: number },
  { job, sent, markSent, signal }: Pick<Dispatch, "job" | "sent" | "markSent" | "signal">,
  watch: Watch,
): Promise<CommandReport | null> {
  const key = { runId: sent?.runId ?? job.runId, id };
  let target = sent && { ...destination.parse(sent.detail), at: sent.at.getTime() };
  // Waking the computer can take long.
  await watch("");
  const failed = sent ? null : await bringFiles(host, thread, signal);
  if (failed) {
    return failed;
  }
  const json = { command, folder: threadFolder(thread.conversationId) };
  const reached = await reach<Report | "lost">(
    host,
    placeOf(thread),
    { method: "PUT", path: pathOf(key), json },
    signal,
    async (computer) => {
      const here = { computerId: computer.id, home: computer.home.toISOString() };
      if (!target) {
        target = { ...here, at: Date.now() };
        return (await markSent(here)) ? null : "lost";
      }
      if (
        target.computerId !== here.computerId ||
        target.home !== here.home ||
        Date.now() - target.at >= COMMAND_MEMORY_MS
      ) {
        return { kind: "unknown", problem: null };
      }
      // Someone can have stopped the run while the computer woke up again.
      return (await watch("")) ? null : "lost";
    },
  );
  if ("refusal" in reached) {
    return reached.refusal === "lost" ? null : reached.refusal;
  }
  if ("off" in reached) {
    const { off: problem, isUnclear } = reached;
    return { kind: sent || isUnclear ? "unknown" : "off", problem };
  }
  const { answer } = reached;
  if (!answer.ok) {
    return { kind: "refused", message: await refusalIn(answer) };
  }
  await answer.body?.cancel();
  return checkCommand(host, thread, key, seconds, signal, watch);
}

/** Ends a command with everything it started, and returns what it wrote. */
export async function stopCommand(
  host: Host,
  thread: AgentThread,
  key: CommandKey,
  signal: AbortSignal,
  watch: Watch,
): Promise<CommandReport | null> {
  const answer = await askAbout(host, thread, key, "DELETE", "", signal);
  return "kind" in answer ? answer : checkCommand(host, thread, key, 0, signal, watch);
}

import { setTimeout as sleep } from "node:timers/promises";
import { commandOutput, problem as refusal, problemStatus } from "@company/computer";
import type { ComputerProblem } from "@company/shared";
import { skillFolder } from "../skills/loaded-skill.text.ts";
import { zipOf } from "../skills/versions.service.ts";
import type { Dispatch } from "../tools/tool.ts";
import { isNobody, isRefused, oldestCommand, pathOf, sendTo } from "./computer.client.ts";
import type { CommandKey } from "./computer.client.ts";
import type { Place } from "./computers.repository.ts";
import { destination } from "./computers.schemas.ts";
import { inputPath, threadFolder } from "./folders.rules.ts";
import { findLast, inThread, placeOf, wake } from "./host.service.ts";
import type { AgentThread, Awake, Host } from "./host.service.ts";
import { cutOutput, LATEST, plain, TAIL } from "./receipts.text.ts";
import type { CommandReport } from "./receipts.text.ts";

/** Seconds that one request waits for a command. */
const WAIT_SECONDS = 20;
const TRIES = 5;
/** Milliseconds between two looks at a command that goes on. */
const LOOK_MS = 500;

interface Request {
  method: "GET" | "PUT" | "DELETE" | "POST";
  path: string;
  json?: unknown;
  bytes?: Uint8Array<ArrayBuffer>;
}

type Report = Exclude<CommandReport, { kind: "known" }>;

/** Where the computer was the last time, and then awake again each time nobody answered there. */
async function* tries(host: Host, place: Place, signal: AbortSignal) {
  const last = await findLast(host, place);
  if (last) {
    yield last;
  }
  for (let attempt = last ? 1 : 0; attempt < TRIES; attempt += 1) {
    yield await wake(host, place, signal);
  }
}

/** One try. `unclear` says that it may have arrived although no answer came back. */
async function tryAt(
  host: Host,
  computer: Awake,
  { method, path, ...body }: Request,
  signal: AbortSignal,
): Promise<Response | "nobody" | "unclear"> {
  try {
    const answer = await sendTo(host, computer, method, path, { ...body, signal });
    if (!isNobody(answer)) {
      return answer;
    }
    await answer.body?.cancel();
    return "nobody";
  } catch (error) {
    signal.throwIfAborted();
    return isRefused(error) ? "nobody" : "unclear";
  }
}

/**
 * Sends something that may be repeated, as the contract of the computer says for each request. An
 * action on a page or the screen never goes through here.
 */
export async function reach(
  host: Host,
  place: Place,
  request: Request,
  signal: AbortSignal,
): Promise<{ answer: Response; computer: Awake } | { off: ComputerProblem }> {
  for await (const computer of tries(host, place, signal)) {
    if ("problem" in computer) {
      return { off: computer.problem };
    }
    const answer = await tryAt(host, computer, request, signal);
    if (typeof answer !== "string") {
      return { answer, computer };
    }
  }
  return { off: "failed" };
}

/** The words of a computer that refused something. */
export async function refusalIn(answer: Response): Promise<string> {
  const { data } = refusal.safeParse(await answer.json().catch(() => null));
  return data?.message ?? `The computer failed with error ${answer.status}.`;
}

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
 * Waits up to this many seconds for the end of a command, and returns what it wrote until then. Null
 * when the run was stopped or has another worker by now.
 */
export async function checkCommand(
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
  const folder = threadFolder(conversationId);
  const { files, skills } = await inThread(host, thread, async (records) => ({
    files: await records.files.uncopied(conversationId, computer.home),
    skills: await records.runSkills.uncopied(conversationId, computer.home),
  }));
  for (const file of files) {
    const bytes = await inThread(host, thread, (records) => records.files.content(file.id));
    if (!bytes) {
      continue;
    }
    const query = new URLSearchParams({ path: `${folder}/${inputPath(file)}`, overwrite: "false" });
    const brought = await bring(host, place, "/files?" + query.toString(), bytes, signal);
    if ("failed" in brought) {
      return brought.failed;
    }
    await inThread(host, thread, (records) => records.files.setCopied(file.id, brought.home));
  }
  for (const skill of skills) {
    const zip = await inThread(host, thread, (records) => zipOf({ records }, skill));
    const query = new URLSearchParams({ path: `${folder}/${skillFolder(skill)}` });
    const brought = await bring(host, place, "/folders?" + query.toString(), zip, signal);
    if ("failed" in brought) {
      return brought.failed;
    }
    await inThread(host, thread, (records) =>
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
export async function runCommand(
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
  const failed = sent ? null : await bringFiles(host, thread, signal);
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
      return checkCommand(host, thread, key, seconds, signal, watch);
    }
    isUnclear ||= answer === "unclear";
  }
  return { kind: isUnclear ? "unknown" : "off", problem: "failed" };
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

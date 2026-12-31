import { createHash } from "node:crypto";
import { FILE_SIZE_LIMIT } from "@company/shared";
import type { ThreadFile } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { refusalIn } from "../computers/computer.client.ts";
import { pathIn } from "../computers/folders.rules.ts";
import { hostOf, inThread, placeOf, placeIn } from "../computers/host.service.ts";
import type { AgentThread, Host } from "../computers/host.service.ts";
import { reach } from "../computers/reach.service.ts";
import { whyOffText } from "../computers/receipts.text.ts";
import type { Bringing, Dispatch } from "../tools/tool.ts";
import { safeName } from "./files.rules.ts";
import { sendAsAgent } from "./files.service.ts";

/** Repeating the call uses the same file and no second one. `parts` tell several of a call apart. */
export function fileIdOf(
  { job, step, call }: Pick<Dispatch, "job" | "step" | "call">,
  ...parts: Array<number>
): string {
  const hash = createHash("sha256")
    .update([job.conversationId, step, call, ...parts].join(" "))
    .digest("hex");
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

/**
 * Keeps the files of each message that this call sends to other agents, or says which one is missing.
 * The call finds them by `fileIdOf` with the place of the message and that of the file in it.
 */
export async function bringFiles(
  context: Bringing,
  messages: Array<Array<string>>,
): Promise<string | null> {
  const wanted = messages.flatMap((paths, message) =>
    paths.map((path, index) => ({ id: fileIdOf(context, message, index), path })),
  );
  if (wanted.length === 0) {
    return null;
  }
  if (!hostOf(context.runtime)) {
    return "You have no computer, so you have no files to send. Nothing was sent.";
  }
  const { host, thread } = placeIn(context);
  for (const file of wanted) {
    const refused = await keepFile(host, thread, file, context.signal);
    if (refused !== null) {
      return `${file.path}: ${refused} Nothing was sent.`;
    }
  }
  return null;
}

/** Reads until the end or until it is too much. A computer can say any length and send more. */
export async function readUpTo(
  answer: Response,
  limit: number,
): Promise<Buffer<ArrayBuffer> | null> {
  const chunks: Array<Uint8Array> = [];
  let size = 0;
  for await (const chunk of answer.body ?? []) {
    size += chunk.length;
    if (size > limit) {
      return null;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** A path starts in the folder of the thread, like a command. */
async function readFile(
  host: Host,
  thread: AgentThread,
  path: string,
  signal: AbortSignal,
): Promise<{ name: string; content: Buffer<ArrayBuffer>; home: Date } | { refused: string }> {
  const query = new URLSearchParams({ path: pathIn(thread.conversationId, path) }).toString();
  const request = { method: "GET", path: "/files?" + query } as const;
  const reached = await reach(host, placeOf(thread), request, signal);
  if ("off" in reached) {
    return { refused: whyOffText(reached.off) };
  }
  const { answer, computer } = reached;
  if (!answer.ok) {
    return { refused: await refusalIn(answer) };
  }
  const content = await readUpTo(answer, FILE_SIZE_LIMIT);
  if (!content) {
    return { refused: "This file is larger than 25 MB, so it cannot be attached." };
  }
  return { name: safeName(path), content, home: computer.home };
}

/**
 * Takes a file from the computer of an agent into its thread, where everyone who sees the thread can
 * download it. `id` is new for each file and stays the same when this is repeated. Then the first one
 * is kept, also when the file has changed since.
 */
export async function attachFile(
  host: Host,
  thread: AgentThread,
  { id, path }: { id: string; path: string },
  signal: AbortSignal,
): Promise<{ file: ThreadFile } | { refused: string }> {
  const found = await readFile(host, thread, path, signal);
  return "refused" in found ? found : saveComputerFile(host, thread, { id, ...found });
}

/** The same for contents that are here already. */
export function saveComputerFile(
  host: Host,
  thread: AgentThread,
  file: { id: string; name: string; content: Buffer<ArrayBuffer>; home: Date },
): Promise<{ file: ThreadFile }> {
  const { agentId, conversationId } = thread;
  const { home, ...kept } = file;
  return inThread(host, thread, async (records) => {
    await records.signingAs(agentId, () =>
      records.files.add({ ...kept, by: agentId, copiedTo: home }),
    );
    const [sent] = await sendAsAgent(records, agentId, conversationId, [file.id]);
    if (!sent) {
      throw new Problem("not_found");
    }
    return { file: sent };
  });
}

/**
 * Keeps a file from the computer of an agent until it is sent to another thread, and returns why it
 * cannot. Repeating this with the same `id` keeps the first one, also when the file has changed or
 * is gone.
 */
async function keepFile(
  host: Host,
  thread: AgentThread,
  { id, path }: { id: string; path: string },
  signal: AbortSignal,
): Promise<string | null> {
  const { agentId } = thread;
  const inFiles = <T>(work: (files: WorkspaceRecords["files"]) => Promise<T>) =>
    inThread(host, thread, (records) => records.signingAs(agentId, () => work(records.files)));
  if (await inFiles((files) => files.find(id))) {
    return null;
  }
  const found = await readFile(host, thread, path, signal);
  if ("refused" in found) {
    return found.refused;
  }
  const { name, content } = found;
  await inFiles((files) => files.add({ id, name, content, by: agentId }));
  return null;
}

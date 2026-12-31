import { FILE_SIZE_LIMIT } from "@company/shared";
import type { ThreadFile } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { reach, refusalIn } from "../computers/commands.service.ts";
import { pathIn } from "../computers/folders.rules.ts";
import { inThread, placeOf } from "../computers/host.service.ts";
import type { AgentThread, Host } from "../computers/host.service.ts";
import { whyOffText } from "../computers/receipts.text.ts";
import { downloadHeader, freeName, safeName } from "./files.rules.ts";

interface Target {
  workspaceId: string;
  fileId: string;
}

/** Waits to be sent with a message. The route has checked the size. */
export function uploadFile(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, fileId }: Target,
  { name: given, content }: { name: string; content: Uint8Array<ArrayBuffer> },
): Promise<ThreadFile> {
  const name = safeName(given);
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    if (!(await records.files.add({ id: fileId, name, content, by: actor.id }))) {
      throw new Problem("already_created");
    }
    return { id: fileId, name, size: content.length };
  });
}

/** For everyone who sees the thread, and for whoever uploaded it before it is sent. */
export function downloadFile(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, fileId }: Target,
): Promise<{ disposition: string; content: Uint8Array<ArrayBuffer> }> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const file = await records.files.find(fileId);
    const content = await records.files.content(fileId);
    if (!file || !content) {
      throw new Problem("not_found");
    }
    return { disposition: downloadHeader(file.name), content };
  });
}

export const isSameFiles = (files: Array<ThreadFile>, ids: Array<string>) =>
  files.length === ids.length && files.every(({ id }, index) => id === ids[index]);

/**
 * The files of a message in the order they were chosen, each under a name that is free in the
 * thread. The message has to say these names, so they are found before it is saved. Nobody else can
 * send or delete these files until the transaction ends. `by` is the person or the agent that added
 * them.
 */
export async function filesToSend(
  { files }: WorkspaceRecords,
  by: string,
  conversationId: string,
  ids: Array<string>,
): Promise<Array<ThreadFile>> {
  if (ids.length === 0) {
    return [];
  }
  const taken = await files.names(conversationId);
  const found = new Map((await files.hold(ids, by, conversationId)).map((file) => [file.id, file]));
  return ids.map((id) => {
    const file = found.get(id);
    if (!file) {
      throw new Problem("file_gone");
    }
    const { size, conversationId: sentIn } = file;
    const name = sentIn === null ? freeName(file.name, taken) : file.name;
    taken.add(name);
    return { id, name, size };
  });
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

/** Puts files that an agent added into a thread and says their names there. */
export const sendAsAgent = (
  records: WorkspaceRecords,
  agentId: string,
  conversationId: string,
  ids: Array<string>,
): Promise<Array<ThreadFile>> =>
  records.signingAs(agentId, async () => {
    const sent = await filesToSend(records, agentId, conversationId, ids);
    await records.files.send(conversationId, sent);
    return sent;
  });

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
export async function keepFile(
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

import type { ThreadFile } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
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

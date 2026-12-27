import type { ThreadFile } from "@company/shared";
import { downloadHeader, freeName, safeName } from "../domain/file.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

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

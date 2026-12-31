import type { ThreadFile } from "@company/shared";

/** Where the commands of a thread run, in the home folder of the computer. */
export const threadFolder = (conversationId: string) => "threads/" + conversationId;

/** What a command of the thread means by this path. The computer starts in the home folder. */
export function pathIn(conversationId: string, path: string): string {
  if (/^~(?:\/|$)/u.test(path)) {
    return "." + path.slice(1);
  }
  return path.startsWith("/") ? path : `${threadFolder(conversationId)}/${path}`;
}

/**
 * Where a file that came with a message is, below the folder of its thread. A folder for each one
 * keeps it apart from everything that the agent made.
 */
export const inputPath = ({ id, name }: Pick<ThreadFile, "id" | "name">) =>
  `inputs/${id.slice(0, 8)}/${name}`;

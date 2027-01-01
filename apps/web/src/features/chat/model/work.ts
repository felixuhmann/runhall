import type { Change, ThreadFile } from "@company/shared";
import type { Work } from "./messages.ts";

type CommandResult = Extract<Work, { kind: "result" }> & {
  change: Extract<Change, { kind: "command" }>;
};
export type CommandWork = Extract<Work, { kind: "running" }> | CommandResult;
export const isCommand = (entry: Work): entry is CommandWork =>
  entry.kind === "running" || (entry.kind === "result" && entry.change?.kind === "command");

/** Its agent went on without it. */
export const wasLeft = (entry: Work): entry is CommandResult =>
  isCommand(entry) && entry.kind === "result" && entry.change.outcome.kind === "running";

/** The ID of its command. Null for any other work. */
export function commandOf(entry: Work): string | null {
  if (!isCommand(entry)) {
    return null;
  }
  return entry.kind === "running" ? entry.command.id : entry.change.id;
}

/** Each command once, as it stood at the last look. */
export const withoutOldLooks = (work: Array<Work>) =>
  work.filter((entry, index) => {
    const id = commandOf(entry);
    return id === null || !work.slice(index + 1).some((later) => commandOf(later) === id);
  });

/** The files that the agent attached to its answer. */
export const attachedIn = (work: Array<Work>): Array<ThreadFile> =>
  work.flatMap((entry) =>
    entry.kind === "result" && entry.change?.kind === "file" ? [entry.change.file] : [],
  );

/** Characters of a command that stand in a line. It opens to show all of it. */
export const COMMAND_LENGTH = 80;

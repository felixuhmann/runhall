import { relative } from "node:path";
import type { MacCall, TokenCounts } from "@company/shared";
import { z } from "zod";
import { shownText } from "../../masking/masker.ts";

const item = z.discriminatedUnion("type", [
  z.object({ type: z.literal("dynamicToolCall"), id: z.string() }),
  z.object({
    type: z.literal("commandExecution"),
    id: z.string(),
    command: z.string(),
    cwd: z.string(),
    /** It has one from the start when it runs without asking. */
    processId: z.string().nullable(),
    status: z.string(),
    aggregatedOutput: z.string().nullable(),
    exitCode: z.number().nullable(),
  }),
  z.object({
    type: z.literal("fileChange"),
    id: z.string(),
    changes: z.array(
      z.object({
        path: z.string(),
        kind: z.object({
          type: z.enum(["add", "delete", "update"]),
          move_path: z.string().nullish(),
        }),
        diff: z.string(),
      }),
    ),
    status: z.string(),
  }),
  z.object({ type: z.literal("webSearch"), id: z.string(), query: z.string() }),
  z.object({ type: z.literal("imageView"), id: z.string(), path: z.string() }),
]);
/** A call that Codex makes. The other kinds of items are none. */
export type Item = z.infer<typeof item>;
export type OwnItem = Exclude<Item, { type: "dynamicToolCall" }>;
export const itemIn = (params: unknown): Item | undefined =>
  z.object({ item }).safeParse(params).data?.item;

const paths = z.array(z.string()).nullish();
/** Codex asks whether a command may run. */
export const commandAsks = z.object({
  itemId: z.string(),
  kind: z.string().default("command"),
  approvalId: z.string().nullish(),
  networkApprovalContext: z.looseObject({}).nullish(),
  reason: z.string().nullish(),
  cwd: z.string().nullish(),
  additionalPermissions: z
    .object({
      network: z.object({ enabled: z.boolean().nullish() }).nullish(),
      fileSystem: z.object({ read: paths, write: paths }).nullish(),
    })
    .nullish(),
});
type CommandAsks = z.infer<typeof commandAsks>;

/** The words in quotes that Codex puts around a script, as a shell reads them. */
const QUOTED = /'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)|([^\s'"\\]+)/gsu;
/** The script that the model wrote. Codex shows it with the shell that runs it. */
function scriptOf(command: string): string {
  const script = /^\S*\/(?:ba|z|da)?sh -c (.*)$/su.exec(command)?.[1];
  let end = 0;
  let text = "";
  for (const { index, 0: all, 1: plain, 2: quoted, 3: escaped, 4: bare } of (script ?? "").matchAll(
    QUOTED,
  )) {
    if (index !== end) {
      return command;
    }
    end += all.length;
    text += plain ?? quoted?.replaceAll(/\\([\\"$`])/gu, "$1") ?? escaped ?? bare ?? "";
  }
  return script === undefined || end < script.length ? command : text;
}

/** What a command asked for beyond reading in the folder of its thread. */
function reachOf({ additionalPermissions: more }: CommandAsks, near = (path: string) => path) {
  const lines = (list: z.infer<typeof paths>) => (list ?? []).map(near).toSorted().join("\n");
  const read = lines(more?.fileSystem?.read);
  const write = lines(more?.fileSystem?.write);
  return {
    ...(read && { read }),
    ...(write && { write }),
    ...(more?.network?.enabled && { network: "yes" }),
    ...(!more && { access: "Everything that you can reach yourself" }),
  };
}

/** The name and input of a call, as a person sees them. `asks` is null for one that just runs. */
export function toolOf(
  its: OwnItem,
  folder: string,
  asks: CommandAsks | null,
): { tool: string; input: MacCall["input"] } {
  const near = (path: string) => {
    const inside = relative(folder, path);
    return inside.startsWith("..") ? path : inside || ".";
  };
  switch (its.type) {
    case "commandExecution":
      return {
        tool: "exec_command",
        input: {
          command: scriptOf(its.command),
          ...(asks?.reason && { description: asks.reason }),
          // Codex reads a short path from where the command runs.
          ...(asks && reachOf(asks, (asks.cwd ?? folder) === folder ? near : undefined)),
        },
      };
    case "fileChange":
      return {
        tool: "apply_patch",
        input: {
          changes: its.changes.map(({ path, kind, diff }) => ({
            change: kind.type,
            file_path: near(path),
            ...(kind.move_path && { moved_to: near(kind.move_path) }),
            // Codex adds words of its own for a file that moves.
            diff: diff.replace(/\n\nMoved to: .*$/u, ""),
          })),
        },
      };
    case "webSearch":
      return { tool: "web_search", input: { query: its.query } };
    case "imageView":
      return { tool: "view_image", input: { file_path: near(its.path) } };
  }
}

const tokens = z.object({
  /** With what came from the cache and went into it. */
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  cacheWriteInputTokens: z.number(),
  /** With what the model thought. */
  outputTokens: z.number(),
});
/** Of the whole thread, and of its last answer. */
export const usage = z.object({ total: tokens, last: tokens });
/**
 * What came to the total since the word before. Codex says `last` again when an answer has no usage, so
 * that counts only at the start, and when the total went down.
 */
export function counting() {
  let before: z.infer<typeof tokens> | null = null;
  return ({ total, last }: z.infer<typeof usage>): TokenCounts => {
    const known = before;
    before = total;
    const grown = known && {
      inputTokens: total.inputTokens - known.inputTokens,
      cachedInputTokens: total.cachedInputTokens - known.cachedInputTokens,
      cacheWriteInputTokens: total.cacheWriteInputTokens - known.cacheWriteInputTokens,
      outputTokens: total.outputTokens - known.outputTokens,
    };
    const used = grown && Object.values(grown).every((it) => it >= 0) ? grown : last;
    return {
      input: Math.max(0, used.inputTokens - used.cachedInputTokens - used.cacheWriteInputTokens),
      cacheRead: used.cachedInputTokens,
      cacheWrite: used.cacheWriteInputTokens,
      cacheWriteHour: 0,
      output: used.outputTokens,
    };
  };
}

/** All that makes a call the same as one that someone allowed. The reason can be worded anew. */
export const exactly = (its: OwnItem, asks: CommandAsks | null): object =>
  its.type === "fileChange"
    ? { changes: its.changes }
    : its.type === "commandExecution"
      ? { command: its.command, ...(asks && reachOf(asks)) }
      : its;

/** Every file that a call changes. */
export const changedBy = (its: OwnItem): Array<string> =>
  its.type === "fileChange"
    ? its.changes.flatMap(({ path, kind }) => [path, ...(kind.move_path ? [kind.move_path] : [])])
    : [];

/** What came of a call. Null for one that Codex left running when its turn was over. */
export function outcomeOf(its: OwnItem | null): { status: "done" | "failed"; text: string } {
  switch (its?.type) {
    case undefined:
      return {
        status: "failed",
        text: "It still ran when the answer was over, so it was stopped. A part of it may have been done.",
      };
    case "commandExecution": {
      const { status, exitCode: code } = its;
      const text = (code ? `Exit code ${code}\n` : "") + (its.aggregatedOutput ?? "");
      return { status: status === "completed" ? "done" : "failed", text: shownText(text) };
    }
    case "fileChange":
      return its.status === "completed"
        ? { status: "done", text: "The change was made." }
        : { status: "failed", text: "The change could not be made." };
    case "webSearch":
      return {
        status: "done",
        text: "OpenAI ran this search. What it found went only to Codex.",
      };
    case "imageView":
      return { status: "done", text: "Codex looked at the picture." };
  }
}

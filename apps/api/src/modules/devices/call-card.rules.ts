import { isDeepStrictEqual } from "node:util";
import { MAC, macCall, macChange } from "@company/shared";
import type { MacCall, RequestContent } from "@company/shared";
import { z } from "zod";
import type { cardOf } from "../runs/requests.text.ts";

/** The same for the database. */
export const MAC_TOOL = MAC;

/** A card for such a call. Only the same call on the same computer can use what someone allows. */
export const macAsk = macCall.extend({
  deviceId: z.uuid(),
  /** Tells two calls apart that look the same because of what is masked or cut. */
  sha: z.string(),
  /** The state of the file that it changes, when it asked. Null when it changes no file. */
  stamp: z.string().nullable(),
  /** Shows where it would run. Null in the folder of the thread. */
  folder: z.string().nullable(),
});
export type MacAsk = z.infer<typeof macAsk>;

/** What became of such a call, as the model and the thread get it. */
export const macResult = macChange
  .omit({ kind: true })
  .extend({ tool: z.string(), text: z.string() });
export type MacResult = z.infer<typeof macResult>;

/** A person allows only what they see, so characters that show nothing get a name. */
const shown = (text: string) =>
  text.replaceAll(/[^\P{C}\t\n]/gu, (it) => `\\u{${(it.codePointAt(0) ?? 0).toString(16)}}`);

const TITLE_LENGTH = 80;
const inTitle = (value: unknown) => {
  const line = shown(typeof value === "string" ? value : "").trim();
  const [first = ""] = line.split("\n");
  const short = Array.from(first).slice(0, TITLE_LENGTH).join("").trimEnd();
  return short === line ? short : short + "…";
};
const fileIn = (value: unknown) =>
  inTitle(typeof value === "string" ? value.split("/").at(-1) : "");

/** What a patch of Codex does to one file. The end can be cut off. */
const patched = z.object({
  changes: z
    .array(
      z.object({
        change: z.enum(["add", "update", "delete"]).catch("update"),
        file_path: z.string().catch(""),
        moved_to: z.string().optional(),
        diff: z.string().catch(""),
      }),
    )
    .catch([]),
});
const verbs = { add: "Write", update: "Change", delete: "Delete" };

const isChanged = (line: string) => /^[+-]/u.test(line);

/** The places that a diff changes, each with a line beside it when something is only added. */
const editsIn = (diff: string) =>
  diff
    .split(/^@@.*\n/mu)
    .filter(Boolean)
    .map((hunk) => {
      const lines = hunk.split("\n").filter((it) => it && !it.startsWith("\\"));
      const start = lines.findIndex(isChanged);
      const isOnlyMore = !lines.some((it) => it.startsWith("-"));
      const end = lines.findLastIndex(isChanged) + 1;
      const own = isOnlyMore
        ? lines.slice(Math.max(start - 1, 0), start === 0 ? end + 1 : end)
        : lines.slice(start, end);
      const without = (sign: string) =>
        own
          .filter((it) => !it.startsWith(sign))
          .map((it) => it.slice(1))
          .join("\n");
      return { old: without("+"), new: without("-") };
    });

/** What the call does, in the words of a person. A tool that is not here goes by its name. */
export function macTitle({ tool, input }: MacCall): string {
  switch (tool) {
    case "apply_patch": {
      const { changes } = patched.parse(input);
      const [only] = changes;
      return only && changes.length === 1
        ? `${verbs[only.change]} ${fileIn(only.file_path)}`
        : `Change ${changes.length} files`;
    }
    case "exec_command":
    case "Bash":
      return "Run " + inTitle(input.command);
    case "view_image":
    case "Read":
      return "Read " + fileIn(input.file_path);
    case "Edit":
      return "Change " + fileIn(input.file_path);
    case "NotebookEdit":
      return "Change " + fileIn(input.notebook_path);
    case "Write":
      return "Write " + fileIn(input.file_path);
    case "WebFetch":
      return "Open " + inTitle(input.url);
    case "web_search":
    case "WebSearch":
      return `Search the web for “${inTitle(input.query)}”`;
    default:
      return "Use " + inTitle(tool);
  }
}

const places = { macos: "On your Mac", linux: "On your Linux computer" };

/** In the order of the card, because the database keeps none. */
const names = new Map([
  ["command", "Command"],
  ["file_path", "File"],
  ["notebook_path", "Notebook"],
  ["content", "Text"],
  ["replace_all", "Every place where it stands"],
  ["read", "May also read"],
  ["write", "May change"],
  ["network", "May use the network"],
  ["access", "May use"],
  ["description", "What it says about it"],
  ["url", "Address"],
  ["query", "Search"],
]);

/** A patch in the words of the other calls, with one part for each file. */
function patchOf(input: MacCall["input"]) {
  const { changes } = patched.parse(input);
  return {
    hasPath: changes.some((it) => it.file_path.startsWith("/")),
    parts: changes.map(({ change, file_path: file, moved_to: next, diff }) => ({
      fields: [
        {
          name:
            change === "delete"
              ? "Removed file"
              : change === "add" && changes.length > 1
                ? "New file"
                : "File",
          value: file,
        },
        ...(next === undefined ? [] : [{ name: "Moved to", value: next }]),
        ...(change === "add" ? [{ name: "Text", value: diff }] : []),
      ],
      edits:
        change === "update"
          ? editsIn(diff)
          : change === "delete" && diff
            ? [{ old: diff, new: "" }]
            : [],
    })),
  };
}

type Shown = MacCall & Pick<MacAsk, "folder">;
/** The card of the call. It has every field, also those of a tool that nobody thought of here. */
export function macCard(
  call: Shown,
  threadFolder: string,
): {
  title: string;
  content: RequestContent;
} {
  const { hasPath, parts } =
    call.tool === "apply_patch" ? patchOf(call.input) : partsOf(call.input);
  return {
    title: `${places[call.platform]}: ${macTitle(call)}`,
    content: {
      kind: "mac",
      platform: call.platform,
      folder: shown(call.folder ?? threadFolder),
      // A command also runs somewhere, and that counts when it is not the folder of the thread.
      hasPath: hasPath && (call.tool !== "exec_command" || call.folder === null),
      parts: parts.map(({ fields, edits }) => ({
        fields: fields.map(({ name, value }) => ({ name: shown(name), value: shown(value) })),
        edits: edits.map((it) => ({ old: shown(it.old), new: shown(it.new) })),
      })),
      isMasked: call.isMasked,
      isCut: call.isCut,
    },
  };
}

function partsOf(input: MacCall["input"]) {
  const { old_string: old, new_string: next, ...rest } = input;
  const isEdit = typeof old === "string" && typeof next === "string";
  const kept = isEdit ? rest : input;
  const known = [...names.keys()].filter((name) => name in kept);
  const others = Object.keys(kept).filter((name) => !names.has(name));
  const { file_path: file, notebook_path: notebook, read, write } = input;
  const fields = [...known, ...others].map((name) => {
    const value = typeof kept[name] === "string" ? kept[name] : JSON.stringify(kept[name]);
    return {
      name: names.get(name) ?? name,
      value: ["read", "write"].includes(name)
        ? value.replace(/^\.$/mu, "The folder of this thread")
        : value,
    };
  });
  return {
    hasPath: [file, notebook, read, write].some((it) => typeof it === "string" && /^\//mu.test(it)),
    parts: [{ fields, edits: isEdit ? [{ old, new: next }] : [] }],
  };
}

/** Whether a person sees the same on the cards of both calls. */
export const looksSame = (one: Shown, other: Shown) =>
  isDeepStrictEqual(macCard(one, ""), macCard(other, ""));

export const macResultOf = (
  call: MacCall,
  { status, text }: Pick<MacResult, "status" | "text">,
): MacResult => ({
  tool: call.tool,
  title: macTitle(call),
  platform: call.platform,
  status,
  text,
});

type Named = Pick<z.infer<typeof cardOf>, "step" | "call">;
const nameOf = ({ step, call }: Named) => `call ${call} in step ${step}`;

export const macWaiting = (card: Named, folder: string | null) =>
  `Waiting for the person. Nothing was done yet. A card shows exactly this call, as ${nameOf(card)}${
    folder === null ? "" : `, in ${folder}`
  }. Do what does not depend on it, say in your answer what is waiting, and end. If they allow it, Runhall tells you, and then you make exactly this call again.`;
export const macDecided = (card: Named) =>
  `This is the same as ${nameOf(card)}, and the person did not allow that one while you wrote this. Nothing was done.`;
export const MAC_UNKNOWN =
  "The computer was lost before it said what came of this call. It may have been done, so Runhall does not make it again. Look for its effect first.";
export const MAC_STOPPED = "Someone pressed Stop while this ran. A part of it may have been done.";
export const MAC_NOT_TOLD =
  "The computer was lost before it heard that this is allowed. Nothing was done. Make exactly this call again.";
export const FILE_CHANGED =
  "The file changed after you allowed this, so nothing was done. A new card asks again.";
export const NOT_REPEATED =
  "It was allowed, but the agent did not make the call again. Nothing was done. A new call asks again.";

/**
 * Someone allowed a call. The coding tool ended its turn meanwhile, so it has to make it again. A model
 * that does not run on the device cannot.
 */
export const macAllowed = (
  card: Named,
  who: string | undefined,
  { tool, input, isMasked, isCut }: MacCall,
  onDevice: boolean,
) => {
  const allowed = `Note from Runhall, not from a person: ${who} allowed ${nameOf(card)} (${tool}). Nothing was done yet.`;
  return onDevice
    ? `${allowed} Make exactly this call again now, before anything else. ${tool === "exec_command" ? "Use the same workdir and permissions." : "If it was in another folder than that of the thread, go there first, with nothing but cd."} A different call or folder asks again.\n${JSON.stringify(input)}${
        isMasked || isCut ? "\nParts are left out here. Write them as you did before." : ""
      }`
    : allowed;
};

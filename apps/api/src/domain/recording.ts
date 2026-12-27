import type { RecordedAction } from "@company/computer";
import { recordedLine } from "@company/shared";
import { z } from "zod";

const lines = z.array(recordedLine);
export type Lines = z.infer<typeof lines>;
export const readLines = (stored: unknown) => lines.parse(stored);

const ROLES: Record<string, string> = {
  a: "link",
  input: "field",
  textarea: "field",
  textbox: "field",
  combobox: "list",
  select: "list",
  div: "element",
  span: "element",
};

const nameOf = ({ role, name }: { role: string; name: string }) => {
  const what = ROLES[role] ?? role;
  return name
    ? `the ${what} “${name}”`
    : `${/^[aeiou]/u.test(what) ? "an" : "a"} ${what} without a name`;
};

/** Enough of a long entry to see what it is. */
const VALUE_LENGTH = 500;
const quoted = (value: string) =>
  value.length > VALUE_LENGTH ? `“${value.slice(0, VALUE_LENGTH)}…” (shortened)` : `“${value}”`;

function describe(action: RecordedAction): string {
  if (action.kind === "navigate") {
    return "Open " + (/^https?:/u.test(action.url) ? action.url : "a page without an address");
  }
  const target = nameOf(action.target);
  switch (action.kind) {
    case "click":
      return `Click ${target}`;
    case "type":
      return action.value === null
        ? `Type something hidden into ${target}`
        : action.value === ""
          ? `Empty ${target}`
          : `Type ${quoted(action.value)} into ${target}`;
    case "choose":
      return action.value === null
        ? `Choose something hidden in ${target}`
        : `Choose ${quoted(action.value)} in ${target}`;
    case "check":
      return `${action.checked ? "Tick" : "Untick"} ${target}`;
    case "upload":
      return `Upload ${quoted(action.value)} with ${target}`;
    case "press":
      return `Press ${action.key} on ${target}`;
  }
}

/** PostgreSQL stores neither NUL nor halves of characters. */
export const storable = (text: string) => text.replaceAll("\0", "").toWellFormed();

/** What someone did, as they and the model read it. A page that opens twice in a row counts once. */
export const linesOf = (actions: Array<RecordedAction>): Lines =>
  actions.flatMap((action, index) => {
    const before = actions[index - 1];
    return action.kind === "navigate" && before?.kind === "navigate" && before.url === action.url
      ? []
      : [{ url: storable(action.url), text: storable(describe(action)) }];
  });

/** Pages that open by themselves show nobody a task. */
export const isShown = (actions: Array<RecordedAction>) =>
  actions.some(({ kind }) => kind !== "navigate");

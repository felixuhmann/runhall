import type { Change, TrashItem } from "@company/shared";
import { listOf } from "../tools/wording.text.ts";
import type { TrashMove } from "./trash.rules.ts";
import { movedItem } from "./trash.schemas.ts";

export function trashChange(tool: string, output: unknown): Change | null {
  if (tool !== "move_to_trash" && tool !== "restore") {
    return null;
  }
  const did = tool === "restore" ? "restored" : "trashed";
  const moved = movedItem.safeParse(output).data;
  return { kind: "trash", did, ...(moved ?? { text: String(output), item: null }) };
}

/** Such as “the deal “Website””. */
export const itemInWords = (item: TrashItem) =>
  item.kind === "issue"
    ? `the issue ${item.key} “${item.title}”`
    : `the ${item.kind} “${item.name}”`;

const NAMED = 20;
/** The names of what goes along. Of many only the first, and how many there are. */
export const namesOf = (named: TrashMove["along"]) =>
  named.length > NAMED
    ? `${named.length}: ${listOf([...named.slice(0, NAMED).map(({ name }) => name), "others"])}`
    : listOf(named.map(({ name }) => name));

export const withOthers = (along: TrashMove["along"]) =>
  along.length > 0 ? ` with ${namesOf(along)}` : "";

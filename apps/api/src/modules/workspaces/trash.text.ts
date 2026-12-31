import type { Change } from "@company/shared";
import { movedItem } from "./trash.schemas.ts";

export function trashChange(tool: string, output: unknown): Change | null {
  if (tool !== "move_to_trash" && tool !== "restore") {
    return null;
  }
  const did = tool === "restore" ? "restored" : "trashed";
  const moved = movedItem.safeParse(output).data;
  return { kind: "trash", did, ...(moved ?? { text: String(output), item: null }) };
}

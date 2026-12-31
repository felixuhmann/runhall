import { salesKind, trashItem } from "@company/shared";
import { z } from "zod";

const kinds = z.enum([...salesKind.options, "issue", "project", "objective"]);
export type TrashKind = z.infer<typeof kinds>;
/** What `move_to_trash` and `restore` take. The ID of an issue is its key. */
export const trashInput = z.object({ kind: kinds, id: z.string() });

export const movedItem = z.object({ text: z.string(), item: trashItem });
export type MovedItem = z.infer<typeof movedItem>;

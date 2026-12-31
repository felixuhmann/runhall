import { trashItem } from "@company/shared";
import { z } from "zod";

export const movedItem = z.object({ text: z.string(), item: trashItem });
export type MovedItem = z.infer<typeof movedItem>;

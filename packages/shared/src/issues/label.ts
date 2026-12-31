import { z } from "zod";
import { id } from "../primitives.ts";

const labelName = z.string().trim().min(1, "Enter a name.").max(40, "Use 40 characters or fewer.");
/** The client picks the ID, so that repeating the request makes no second label. */
export const createLabelInput = z.object({ id, name: labelName });
export type CreateLabelInput = z.infer<typeof createLabelInput>;
export const renameLabelInput = z.object({ name: labelName });

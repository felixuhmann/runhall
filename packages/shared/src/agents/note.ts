import { z } from "zod";
import { lastEdit } from "../names.ts";
import { UNPRINTABLE, printableLines } from "../primitives.ts";

export const NOTE_LENGTH = 2000;
const noteText = z
  .string()
  .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
  .trim()
  .max(NOTE_LENGTH, `Use ${NOTE_LENGTH.toLocaleString("en")} characters or fewer.`)
  .regex(printableLines, UNPRINTABLE);
/** `baseRevision` is the revision the writer started from. An empty text clears the note. */
export const saveNoteInput = z.object({ text: noteText, baseRevision: z.int().min(0) });
/** What an agent knows about the caller. The revision is 0 before the first note. */
export const personNote = z.object({
  revision: z.int(),
  text: z.string(),
  /** Null while the note is empty. */
  lastEdit: lastEdit.nullable(),
});

export type PersonNote = z.infer<typeof personNote>;
export type SaveNoteInput = z.infer<typeof saveNoteInput>;

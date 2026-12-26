import { NOTE_LENGTH, saveNoteInput } from "@company/shared";
import type { PersonNote, SaveNoteInput } from "@company/shared";
import { applyEdits, explainRefusal } from "../domain/edits.ts";
import type { Edit } from "../domain/edits.ts";
import type { Remembered } from "../domain/remember.ts";
import { authorOf } from "../repositories/actor-records.ts";
import type { NoteKey } from "../repositories/note-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { agentFor } from "./agents.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  agentId: string;
}

type NoteRow = Awaited<ReturnType<WorkspaceRecords["notes"]["newest"]>>;

const toNote = (row: NoteRow): PersonNote => ({
  revision: row?.revision ?? 0,
  text: row?.text ?? "",
  lastEdit: row?.text ? { by: authorOf(row.author), at: row.createdAt.toISOString() } : null,
});

export function readNote(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<PersonNote> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await agentFor(entry, agentId);
    return toNote(await entry.records.notes.newest({ agentId, userId: actor.id }));
  });
}

export function saveNote(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  { text, baseRevision }: SaveNoteInput,
): Promise<PersonNote> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { notes } = entry.records;
    const key = { agentId, userId: actor.id };
    await agentFor(entry, agentId);
    await notes.lock(key);
    const current = toNote(await notes.newest(key));
    if (text === current.text) {
      return current;
    }
    if (baseRevision !== current.revision) {
      throw new Problem("changed_elsewhere");
    }
    await notes.save(actor.id, key, text);
    return toNote(await notes.newest(key));
  });
}

const counted = (length: number) =>
  `${length.toLocaleString("en")} of ${NOTE_LENGTH.toLocaleString("en")} characters`;

/**
 * An agent changes passages of its note about the person whose words began the run. Runs inside the
 * transaction of the caller, which entered as whoever reads in the thread and holds the shared
 * workspace lock. It refuses instead of throwing, so that the caller can save the answer with the
 * rest of its work. After a refusal the text holds the whole note.
 */
export async function editNote(
  { notes, member }: Pick<WorkspaceRecords, "notes" | "member">,
  key: NoteKey,
  edits: ReadonlyArray<Edit>,
): Promise<Remembered> {
  // A shared run goes on without the person who began it. The lock keeps them here until the end.
  const person = await member(key.userId);
  if (!person) {
    return {
      isSaved: false,
      revision: 0,
      text: "The person this note is about has left the workspace. Nothing was saved.",
    };
  }
  const note = `Your note about ${person.user.name}`;
  await notes.lock(key);
  const { text, revision } = toNote(await notes.newest(key));
  const refuse = (why: string): Remembered => ({
    isSaved: false,
    revision,
    text: `${why} Nothing was saved. ${note} has ${counted(text.length)}${text ? ` and says:\n\n${text}` : "."}`,
  });
  const edited = applyEdits(text, edits);
  if ("refusal" in edited) {
    return refuse(explainRefusal(edited.refusal, "note"));
  }
  const checked = saveNoteInput.shape.text.safeParse(edited.text);
  if (!checked.success) {
    return refuse(
      edited.text.length > NOTE_LENGTH
        ? `With this the note would have ${counted(edited.text.length)}. Shorten or remove something in the same call.`
        : "The new text contains characters that cannot be saved.",
    );
  }
  return {
    isSaved: true,
    revision: checked.data === text ? revision : await notes.save(key.agentId, key, checked.data),
    text: `Saved. ${note} has ${counted(checked.data.length)}.`,
  };
}

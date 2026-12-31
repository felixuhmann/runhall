import { NOTE_LENGTH, saveNoteInput } from "@company/shared";
import type { PersonNote, SaveNoteInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { authorOf } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { applyEdits, explainRefusal } from "../../platform/text-edits.ts";
import type { Edit } from "../../platform/text-edits.ts";
import { agentFor } from "./agents.service.ts";
import type { NoteKey } from "./notes.repository.ts";
import type { Remembered } from "./notes.rules.ts";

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

/** Needs the lock on the note. An empty text also takes its words out of the threads of its person. */
async function save(
  { notes, events, actingAs }: Pick<WorkspaceRecords, "notes" | "events" | "actingAs">,
  authorId: string,
  key: NoteKey,
  text: string,
): Promise<number> {
  const revision = await notes.save(authorId, key, text);
  if (text === "") {
    await actingAs(key.userId, () => events.clearNotes(key.agentId));
  }
  return revision;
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
    await save(entry.records, actor.id, key, text);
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
  records: Pick<WorkspaceRecords, "notes" | "events" | "actingAs" | "members">,
  key: NoteKey,
  edits: ReadonlyArray<Edit>,
): Promise<Remembered> {
  const { notes, members } = records;
  // A shared run goes on without the person who began it. The lock keeps them here until the end.
  const person = await members.find(key.userId);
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
  if (checked.data === text) {
    return refuse("The note already says this.");
  }
  return {
    isSaved: true,
    revision: await save(records, key.agentId, key, checked.data),
    text: `Saved. ${note} has ${counted(checked.data.length)}.`,
  };
}

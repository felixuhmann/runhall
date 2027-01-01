import { saveNoteInput } from "@company/shared";
import type { PersonNote } from "@company/shared";
import { useState } from "react";
import { toast } from "sonner";
import { useClearNote, useSaveNote } from "@/features/agents/api/mutations";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";

/** Spaces around the text are not saved, so they are no change. */
const isSame = (one: string, other: string) => one.trim() === other.trim();

/** What someone changes on the note about them, while others and agents can change it too. */
export function useNoteEdit(agentId: string, note: PersonNote) {
  const { workspace } = useShell();
  /** What someone writes, and the note as it was when they began. */
  const [written, setWritten] = useState<{ on: PersonNote; text: string } | null>(null);
  const edit = written && !isSame(written.text, note.text) ? written : null;
  const text = written?.text ?? note.text;
  const isUnsaved = edit !== null;
  /** It changed meanwhile, in another window or in a thread. */
  const isBehind = edit !== null && !isSame(edit.on.text, note.text);
  const [problem, setProblem] = useState<string>();
  /** The note as it was when someone chose to clear it. */
  const [toClear, setToClear] = useState<PersonNote | null>(null);
  const change = useSaveNote(workspace.id, agentId);
  const draft = useFormDraft(isUnsaved, text);
  const clear = useClearNote(workspace.id, agentId, (toClear ?? note).revision);
  /** The question is about the note that was on screen. Another one has to be looked at first. */
  const isOther = toClear !== null && !clear.isPending && toClear.revision !== note.revision;
  const askToClear = () => {
    clear.reset();
    setToClear(note);
  };
  const save = () => {
    const checked = saveNoteInput.shape.text.safeParse(text);
    setProblem(checked.error?.issues[0]?.message);
    if (!checked.success) {
      return;
    }
    if (checked.data === "" && note.text) {
      askToClear();
      return;
    }
    change.mutate(
      { text, baseRevision: note.revision },
      {
        onSuccess: () => {
          setWritten(null);
          toast.success("Note saved.");
        },
      },
    );
  };
  const discard = () => {
    change.reset();
    setProblem(undefined);
    setWritten(null);
    setToClear(null);
  };
  return {
    text,
    isUnsaved,
    isBehind,
    isOther,
    /** Whether someone is asked if they want to clear it. */
    isClearing: toClear !== null && !isOther,
    problem,
    change,
    clear,
    draft,
    write: (next: string) => {
      setProblem(undefined);
      setToClear(null);
      setWritten({ on: edit?.on ?? note, text: next });
    },
    save,
    discard,
    askToClear,
    /** Closes that question, so that the note stays. */
    keep: () => {
      setToClear(null);
    },
  };
}

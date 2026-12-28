/** What someone writes and has not saved. */
export interface Draft {
  isUnsaved: () => boolean;
  /** What is not saved, as text to copy. */
  unsavedText: () => string;
  /** Resolves to whether everything is saved. */
  flush: () => Promise<boolean>;
  /** Sends the text of a window that closes. Returns whether that works. */
  saveLast: () => boolean;
}

/** Several drafts on one screen, which can have only one `LeaveGuard`. */
export const allOf = (drafts: Array<Draft>): Draft => ({
  isUnsaved: () => drafts.some((draft) => draft.isUnsaved()),
  unsavedText: () => drafts.flatMap((draft) => draft.unsavedText() || []).join("\n\n"),
  flush: async () => (await Promise.all(drafts.map((draft) => draft.flush()))).every(Boolean),
  saveLast: () => drafts.map((draft) => draft.saveLast()).every(Boolean),
});

type Ask = (leave: () => void) => void;

/** One for each form on screen, the newest last. A dialog has its own above the form that opened it. */
const guards = new Set<{ ask: Ask; text: () => string }>();

/**
 * While a draft is unsaved, `ask` asks its writer before anything calls `leave`. A window that closes
 * asks by itself, unless `canClose` says that nothing gets lost. `text` is what nobody has saved.
 */
export function guardLeaving(ask: Ask, canClose: () => boolean, text: () => string): () => void {
  const guard = { ask, text };
  const warn = (event: BeforeUnloadEvent) => {
    if (guards.has(guard) && !canClose()) {
      event.preventDefault();
    }
  };
  guards.add(guard);
  window.addEventListener("beforeunload", warn);
  return () => {
    guards.delete(guard);
    window.removeEventListener("beforeunload", warn);
  };
}

/** What the forms on screen hold and nobody has saved, as text to copy. */
export const unsavedText = () => [...guards].flatMap(({ text }) => text() || []).join("\n\n");

/** Runs `leave`, after asking if there is an unsaved draft. For exits the router does not see. */
export function askToLeave(leave: () => void) {
  const newest = [...guards].at(-1);
  if (newest) {
    newest.ask(leave);
  } else {
    leave();
  }
}

/** The drafts are given up, so closing the window needs no second question. */
export function stopAsking() {
  guards.clear();
}

/**
 * The draft of a form with a Save button, for a `LeaveGuard`. Leaving never saves it, so that asks
 * whenever something changed. `onChange` hears when that begins and ends.
 */
export function formDraft(onChange?: (isUnsaved: boolean) => void) {
  let isUnsaved = false;
  let written = "";
  return {
    /** `text` is what someone wrote in it, if they should be able to copy it. */
    set: (next: boolean, text = "") => {
      written = text;
      if (next !== isUnsaved) {
        isUnsaved = next;
        onChange?.(next);
      }
    },
    unsavedText: () => (isUnsaved ? written : ""),
    isUnsaved: () => isUnsaved,
    flush: () => Promise.resolve(!isUnsaved),
    saveLast: () => !isUnsaved,
  };
}
export type FormDraft = ReturnType<typeof formDraft>;

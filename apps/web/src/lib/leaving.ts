type Ask = (leave: () => void) => void;

let ask: Ask | null = null;
let read = () => "";

/**
 * While a draft is unsaved, `next` asks its writer before anything calls `leave`. A window that closes
 * asks by itself, unless `canClose` says that nothing gets lost. `text` is what nobody has saved.
 */
export function guardLeaving(next: Ask, canClose: () => boolean, text: () => string): () => void {
  const warn = (event: BeforeUnloadEvent) => {
    if (ask && !canClose()) {
      event.preventDefault();
    }
  };
  ask = next;
  read = text;
  window.addEventListener("beforeunload", warn);
  return () => {
    ask = null;
    read = () => "";
    window.removeEventListener("beforeunload", warn);
  };
}

/** What the form on screen holds and nobody has saved, as text to copy. */
export const unsavedText = () => read();

/** Runs `leave`, after asking if there is an unsaved draft. For exits the router does not see. */
export function askToLeave(leave: () => void) {
  if (ask) {
    ask(leave);
  } else {
    leave();
  }
}

/** The draft is given up, so closing the window needs no second question. */
export function stopAsking() {
  ask = null;
}

/**
 * The draft of a form with a Save button, for a `LeaveGuard`. Leaving never saves it, so that asks
 * whenever something changed.
 */
export function formDraft() {
  let isUnsaved = false;
  let written = "";
  return {
    /** `text` is what someone wrote in it, if they should be able to copy it. */
    set: (next: boolean, text = "") => {
      isUnsaved = next;
      written = text;
    },
    unsavedText: () => (isUnsaved ? written : ""),
    isUnsaved: () => isUnsaved,
    flush: () => Promise.resolve(!isUnsaved),
    saveLast: () => !isUnsaved,
  };
}

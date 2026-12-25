type Ask = (leave: () => void) => void;

let ask: Ask | null = null;

/** While a draft is unsaved, `next` asks its writer before anything calls `leave`. */
export function guardLeaving(next: Ask): () => void {
  const warn = (event: BeforeUnloadEvent) => {
    if (ask) {
      event.preventDefault();
    }
  };
  ask = next;
  window.addEventListener("beforeunload", warn);
  return () => {
    ask = null;
    window.removeEventListener("beforeunload", warn);
  };
}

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

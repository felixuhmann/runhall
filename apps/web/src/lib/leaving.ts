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

/** What someone wanted to do when words were not saved. */
interface Question {
  leave: () => void;
  stay: () => void;
}

/**
 * One for each `LeaveGuard` on screen, by its ID and the newest last, so that a dialog stands after
 * what opened it. A guard keeps its place when it gets its draft later.
 */
const drafts = new Map<string, Draft | undefined>();
let question: Question | null = null;
const listeners = new Set<() => void>();

const newest = () => [...drafts.keys()].at(-1);
const known = () => [...drafts.values()].flatMap((draft) => draft ?? []);
function ask(next: Question | null) {
  question = next;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
/** The question that this guard has to show. The newest shows it, so it stands above every dialog. */
export const questionFor = (guard: string) => (guard === newest() ? question : null);

export function guardDraft(guard: string, draft: Draft | undefined) {
  drafts.set(guard, draft);
  ask(question);
}
export function dropGuard(guard: string) {
  drafts.delete(guard);
  ask(drafts.size > 0 ? question : null);
}

export const isUnsaved = () => known().some((draft) => draft.isUnsaved());

/** What nobody has saved on the screen, as text to copy. */
export const unsavedText = () =>
  known()
    .flatMap((draft) => draft.unsavedText() || [])
    .join("\n\n");

/** For a window that closes. Returns whether nothing gets lost. */
export const saveLast = () =>
  known()
    .map((draft) => draft.saveLast())
    .every(Boolean);

/** Saves what these drafts can save by themselves. Asks before `leave` when that is not everything. */
async function saveOrAsk(these: Array<Draft>, { leave, stay }: Question) {
  const saved = await Promise.all(these.map((draft) => draft.flush()));
  if (saved.every(Boolean) || drafts.size === 0) {
    leave();
    return;
  }
  ask({
    leave: () => {
      ask(null);
      leave();
    },
    stay: () => {
      ask(null);
      stay();
    },
  });
}

/** Runs `leave`, after asking if anything on the screen is not saved. */
export function askToLeave(leave: () => void, stay: () => void = () => undefined) {
  void saveOrAsk(known(), { leave, stay });
}

/** Runs `close` for the dialog in front, after asking if its own words are not saved. */
export function askToClose(close: () => void) {
  void saveOrAsk(known().slice(-1), { leave: close, stay: () => undefined });
}

/** The drafts are given up, so closing the window needs no second question. */
export function stopAsking() {
  drafts.clear();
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
        ask(question);
      }
    },
    unsavedText: () => (isUnsaved ? written : ""),
    isUnsaved: () => isUnsaved,
    flush: () => Promise.resolve(!isUnsaved),
    saveLast: () => !isUnsaved,
  };
}
export type FormDraft = ReturnType<typeof formDraft>;

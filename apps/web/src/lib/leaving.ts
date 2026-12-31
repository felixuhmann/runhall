/** What someone writes and has not saved. */
export interface Draft {
  isUnsaved: () => boolean;
  /** What is not saved, as text to copy. */
  unsavedText: () => string;
  /** Resolves to whether everything is saved. */
  flush: () => Promise<boolean>;
  /** Sends the text of a window that closes. Returns whether that works. */
  saveLast: () => boolean;
  /** Whether a form is on its way. Nobody can take it back then, so nothing leaves it. */
  isSaving: () => boolean;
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
const drafts = new Map<string, { draft: Draft | undefined; place: string | null }>();
let question: Question | null = null;
const listeners = new Set<() => void>();

const newest = () => [...drafts.keys()].at(-1);
const known = () => [...drafts.values()].flatMap(({ draft }) => draft ?? []);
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

/** For a draft that saves by itself. It tells when it has something to save, and when no longer. */
export const tellOfDraft = () => {
  ask(question);
};

/** `place` is the record on whose screen someone writes it. */
export function guardDraft(guard: string, draft: Draft | undefined, place: string | null = null) {
  drafts.set(guard, { draft, place });
  ask(question);
}
export function dropGuard(guard: string) {
  drafts.delete(guard);
  ask(drafts.size > 0 ? question : null);
}

/** Whether the dialog in front saves, so that it has to stay open. */
export const isSavingInFront = () => known().at(-1)?.isSaving() ?? false;

export const isUnsaved = () => known().some((draft) => draft.isUnsaved());

/** Whether something is not saved that someone wrote on the screen of this record. */
export const isUnsavedIn = (record: string) =>
  [...drafts.values()].some(({ draft, place }) => place === record && draft?.isUnsaved() === true);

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

/**
 * Saves what these drafts can save by themselves. Asks before `leave` when that is not everything,
 * and stays without a question while a form is on its way.
 */
async function saveOrAsk(these: Array<Draft>, { leave, stay }: Question) {
  if (these.some((draft) => draft.isSaving())) {
    stay();
    return;
  }
  const saved = await Promise.all(these.map((draft) => draft.flush()));
  // Someone can send a form while the text behind it saves.
  if (these.some((draft) => draft.isSaving())) {
    stay();
    return;
  }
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
  let isSaving = false;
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
    setSaving: (next: boolean) => {
      if (next !== isSaving) {
        isSaving = next;
        ask(question);
      }
    },
    isSaving: () => isSaving,
    unsavedText: () => (isUnsaved ? written : ""),
    isUnsaved: () => isUnsaved,
    flush: () => Promise.resolve(!isUnsaved),
    saveLast: () => !isUnsaved,
  };
}
export type FormDraft = ReturnType<typeof formDraft>;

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

/** What a draft belongs to. That never depends on what else is on the screen, or came later. */
interface Place {
  /** The keys of the records around it. They stay on the screen when they are gone. */
  records: ReadonlyArray<string>;
  /** The dialogs around it, the outermost first. Each asks before it closes. */
  dialogs: ReadonlyArray<string>;
}
export const NOWHERE: Place = { records: [], dialogs: [] };

/** What someone wanted to do when words were not saved. */
interface Question {
  /** The one to close, or null to leave everything. */
  dialog: string | null;
  leave: () => void;
  stay: () => void;
}

/** One for each `LeaveGuard` on screen, by its ID. A guard can get its draft later. */
const drafts = new Map<string, { draft: Draft | undefined; place: Place }>();
let question: Question | null = null;
const listeners = new Set<() => void>();

const known = (isIn: (place: Place) => boolean = () => true) =>
  [...drafts.values()].flatMap(({ draft, place }) => (draft && isIn(place) ? draft : []));
/**
 * The guard that shows the question, which has to stand above every dialog. That is one in the
 * dialog to close. For leaving it is one in the dialog that opened last, if there is any.
 */
function asker() {
  const guards = [...drafts].map(([id, { place }]) => ({ id, dialogs: place.dialogs }));
  const inFront = guards.findLast(({ dialogs }) =>
    question?.dialog ? dialogs.includes(question.dialog) : dialogs.length > 0,
  );
  return (inFront ?? (question?.dialog ? undefined : guards.at(-1)))?.id;
}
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
/** The question that this guard has to show. */
export const questionFor = (guard: string) => (guard === asker() ? question : null);

/** For a draft that saves by itself. It tells when it has something to save, and when no longer. */
export const tellOfDraft = () => {
  ask(question);
};

export function guardDraft(guard: string, draft: Draft | undefined, place: Place) {
  drafts.set(guard, { draft, place });
  ask(question);
}
export function dropGuard(guard: string) {
  drafts.delete(guard);
  ask(asker() === undefined ? null : question);
}

/** Whether this dialog or one inside it saves, so that it has to stay open. */
export const isSavingIn = (dialog: string) =>
  known((place) => place.dialogs.includes(dialog)).some((draft) => draft.isSaving());

export const isUnsaved = () => known().some((draft) => draft.isUnsaved());

/** Whether something is not saved that someone wrote on this record. */
export const isUnsavedOn = (record: string) =>
  known(({ records }) => records.includes(record)).some((draft) => draft.isUnsaved());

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
async function saveOrAsk(these: Array<Draft>, { dialog, leave, stay }: Question) {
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
    dialog,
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
  void saveOrAsk(known(), { dialog: null, leave, stay });
}

/** Runs `close` for this dialog, after asking if its own words are not saved. */
export function askToClose(dialog: string, close: () => void) {
  const own = known((place) => place.dialogs.includes(dialog));
  void saveOrAsk(own, { dialog, leave: close, stay: () => undefined });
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
  let written: string | (() => string) = "";
  let isSaving = false;
  return {
    /**
     * `text` is what someone wrote in it, if they should be able to copy it. A function for what takes
     * a while to put together. It runs only when someone needs the text.
     */
    set: (next: boolean, text: string | (() => string) = "") => {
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
    unsavedText: () => {
      if (!isUnsaved) {
        return "";
      }
      return typeof written === "string" ? written : written();
    },
    isUnsaved: () => isUnsaved,
    flush: () => Promise.resolve(!isUnsaved),
    saveLast: () => !isUnsaved,
  };
}
export type FormDraft = ReturnType<typeof formDraft>;

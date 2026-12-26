import { pageTextInput } from "@company/shared";
import type { Page, PageTextInput, SavePageInput } from "@company/shared";
import { codeOf } from "./api.ts";

const PAUSE = 2000;
/** Someone who never pauses still gets saved this often. */
const LONGEST = 20_000;
const RETRY = 10_000;
/** A browser sends this much for a page that is closing, and leaves room for the rest of the request. */
const LAST_REQUEST_BYTES = 60_000;

export type SaveState =
  | { kind: "saved"; at: number | null }
  | { kind: "unsaved" }
  | { kind: "saving" }
  | { kind: "conflict" }
  /** The text breaks a rule, so it was not sent. */
  | { kind: "refused"; reason: string }
  | { kind: "failed"; error: unknown };

/**
 * Saves a page while someone writes it, one request at a time. A request that got no answer may still
 * have arrived, so it goes out again as it was before anything newer. The server answers a repeated
 * save the same way, and the writer never seems to compete with themselves.
 */
export class Autosave {
  state: SaveState = { kind: "saved", at: null };
  readonly #listeners = new Set<() => void>();
  readonly #read: () => PageTextInput | undefined;
  readonly #send: (input: SavePageInput, isLast: boolean) => Promise<Page>;
  #page: Page;
  #isUnsaved = false;
  #savedAt: number | null = null;
  #unanswered: SavePageInput | null = null;
  #running: Promise<boolean> | null = null;
  #pause: ReturnType<typeof setTimeout> | undefined;
  #limit: ReturnType<typeof setTimeout> | undefined;

  constructor(
    page: Page,
    /** Undefined once the editor is gone. A save on its way is then the last one. */
    read: () => PageTextInput | undefined,
    send: (input: SavePageInput, isLast: boolean) => Promise<Page>,
  ) {
    this.#page = page;
    this.#read = read;
    this.#send = send;
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  getState = () => this.state;

  get revision() {
    return this.#page.revision;
  }

  isUnsaved = () => this.#isUnsaved || this.#running !== null;

  unsavedText = () => {
    const text = this.isUnsaved() ? this.#read() : undefined;
    return text ? `${text.title}\n\n${text.body}` : "";
  };

  /** Tells it that the text changed. */
  touch = () => {
    this.#isUnsaved = true;
    if (this.state.kind === "conflict") {
      return;
    }
    if (this.state.kind !== "saving" && this.state.kind !== "failed") {
      this.#show({ kind: "unsaved" });
    }
    this.#saveIn(PAUSE);
    this.#limit ??= setTimeout(() => void this.flush(), LONGEST);
  };

  /** Saves at once. Resolves to whether everything is saved. */
  flush = async (): Promise<boolean> => {
    this.#stopTimers();
    if (this.#running) {
      await this.#running;
    }
    while (this.#isUnsaved) {
      this.#running ??= this.#save().finally(() => {
        this.#running = null;
      });
      if (!(await this.#running)) {
        return false;
      }
    }
    return true;
  };

  /** For a window that closes. Returns whether the browser will still deliver the text. */
  saveLast = (): boolean => {
    if (!this.isUnsaved()) {
      return true;
    }
    // After a failure or during a request nobody can tell what this one would meet.
    const input = this.state.kind === "unsaved" ? this.#next() : null;
    if (!input || new Blob([JSON.stringify(input)]).size > LAST_REQUEST_BYTES) {
      void this.flush();
      return false;
    }
    this.#send(input, true).catch(() => null);
    return true;
  };

  /** Saves over a newer revision that the writer has seen. */
  overwrite = (revision: number) => {
    this.#page = { ...this.#page, revision };
    this.#show({ kind: "unsaved" });
    void this.flush();
  };

  /** Continues from a newer page, unless that would lose text. Returns whether it did. */
  adopt = (page: Page, isForced = false): boolean => {
    if (page.revision <= this.#page.revision || (this.#isUnsaved && !isForced) || this.#running) {
      return false;
    }
    this.#stopTimers();
    this.#page = page;
    this.#isUnsaved = false;
    this.#unanswered = null;
    this.#show({ kind: "saved", at: null });
    return true;
  };

  dispose = () => {
    this.#stopTimers();
  };

  #show(state: SaveState) {
    this.state = state;
    for (const listener of this.#listeners) {
      listener();
    }
  }

  #stopTimers() {
    clearTimeout(this.#pause);
    clearTimeout(this.#limit);
    this.#limit = undefined;
  }

  #saveIn(milliseconds: number) {
    clearTimeout(this.#pause);
    this.#pause = setTimeout(() => void this.flush(), milliseconds);
  }

  /** What to send now, or null when the text cannot be saved as it is. */
  #next(): SavePageInput | null {
    if (this.#unanswered) {
      return this.#unanswered;
    }
    const text = pageTextInput.safeParse(this.#read());
    if (!text.success) {
      this.#show({ kind: "refused", reason: text.error.issues[0]?.message ?? "" });
      return null;
    }
    return { ...text.data, baseRevision: this.#page.revision };
  }

  /** One request. What someone writes meanwhile counts as unsaved again. */
  async #save(): Promise<boolean> {
    const isRepeated = this.#unanswered !== null;
    if (!isRepeated && this.state.kind === "conflict") {
      return false;
    }
    const input = this.#next();
    if (!input) {
      return false;
    }
    if (!isRepeated) {
      this.#isUnsaved = false;
      if (input.title === this.#page.title && input.body === this.#page.body) {
        this.#show({ kind: "saved", at: this.#savedAt });
        return true;
      }
    }
    this.#show({ kind: "saving" });
    try {
      this.#page = await this.#send(input, false);
      this.#unanswered = null;
      this.#savedAt = Date.now();
      this.#show(this.#isUnsaved ? { kind: "unsaved" } : { kind: "saved", at: this.#savedAt });
      return true;
    } catch (error) {
      this.#isUnsaved = true;
      const code = codeOf(error);
      this.#unanswered = code ? null : input;
      this.#stopTimers();
      if (code === "changed_elsewhere") {
        this.#show({ kind: "conflict" });
      } else {
        this.#show({ kind: "failed", error });
        if (!code) {
          this.#saveIn(RETRY);
        }
      }
      return false;
    }
  }
}

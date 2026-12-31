import type { Page, PageTextInput, SavePageInput } from "@company/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { Refusal } from "@/lib/api/refusal";
import { Autosave } from "./autosave.ts";

const page = (revision: number, body: string): Page => ({
  id: "a",
  parentId: null,
  title: "Plan",
  body,
  revision,
  lastEdit: {
    by: { name: "Mira Klein", face: null },
    at: "2026-12-25T10:00:00.000Z",
    thread: null,
  },
  access: { kind: "everyone" },
  canManageAccess: true,
  projects: [],
  companies: [],
  deals: [],
});

/** A server that takes a save when `answers` holds nothing else to do with it. */
function setUp() {
  let text: PageTextInput = { title: "Plan", body: "Start" };
  let current = page(1, "Start");
  const sent: Array<SavePageInput & { isLast: boolean }> = [];
  const answers: Array<() => Promise<Page>> = [];
  const save = ({ body, baseRevision }: SavePageInput) => {
    current = page(baseRevision + 1, body);
    return Promise.resolve(current);
  };
  const autosave = new Autosave(
    current,
    () => text,
    (input, isLast) => {
      sent.push({ ...input, isLast });
      return answers.shift()?.() ?? save(input);
    },
  );
  const write = (body: string) => {
    text = { ...text, body };
    autosave.touch();
  };
  return { autosave, sent, answers, write };
}

const refuse = (code: string) => () => Promise.reject(new Refusal(code));
const unplug = () => Promise.reject(new TypeError("Failed to fetch"));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("saving by itself", () => {
  it("waits for a pause, and saves one that never comes after twenty seconds", async () => {
    const { autosave, sent, write } = setUp();
    write("One");
    expect(autosave.state.kind).toBe("unsaved");
    await vi.advanceTimersByTimeAsync(1900);
    write("Two");
    await vi.advanceTimersByTimeAsync(1900);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(sent).toEqual([{ title: "Plan", body: "Two", baseRevision: 1, isLast: false }]);
    expect(autosave.state.kind).toBe("saved");

    for (let second = 0; second < 21; second += 1) {
      write(`Word ${second}`);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(sent).toHaveLength(2);
  });

  it("sends nothing when the text is what the server has", async () => {
    const { autosave, sent, write } = setUp();
    write("Changed");
    write("Start");
    expect(await autosave.flush()).toBe(true);
    expect(sent).toEqual([]);
  });

  it("sends one request at a time and saves what was written meanwhile", async () => {
    const { autosave, sent, answers, write } = setUp();
    const waiting: Array<(page: Page) => void> = [];
    answers.push(
      () =>
        new Promise((resolve) => {
          waiting.push(resolve);
        }),
    );
    write("One");
    const done = autosave.flush();
    write("Two");
    void autosave.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    waiting[0]?.(page(2, "One"));
    expect(await done).toBe(true);
    expect(sent.map(({ body, baseRevision }) => [body, baseRevision])).toEqual([
      ["One", 1],
      ["Two", 2],
    ]);
    expect(autosave.isUnsaved()).toBe(false);
  });
});

it("has nothing unsaved in the moment in which it says so", async () => {
  const { autosave, write } = setUp();
  const heard: Array<[string, boolean]> = [];
  autosave.subscribe(() => heard.push([autosave.state.kind, autosave.isUnsaved()]));
  write("More");
  await autosave.flush();
  expect(heard).toEqual([
    ["unsaved", true],
    ["saving", true],
    ["saved", false],
  ]);
});

describe("a save that fails", () => {
  it("goes out again as it was before anything newer", async () => {
    const { autosave, sent, answers, write } = setUp();
    answers.push(unplug);
    write("One");
    expect(await autosave.flush()).toBe(false);
    expect(autosave.state.kind).toBe("failed");
    write("Two");
    expect(await autosave.flush()).toBe(true);
    expect(sent.map(({ body, baseRevision }) => [body, baseRevision])).toEqual([
      ["One", 1],
      ["One", 1],
      ["Two", 2],
    ]);
  });

  it("tries again by itself without an answer, but not after a refusal", async () => {
    const { autosave, sent, answers, write } = setUp();
    answers.push(unplug);
    write("One");
    await autosave.flush();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(2);
    expect(autosave.state.kind).toBe("saved");

    answers.push(refuse("not_found"));
    write("Two");
    await autosave.flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(3);
    expect(autosave.isUnsaved()).toBe(true);
  });

  it("does not send text that breaks a rule", async () => {
    const { autosave, sent, write } = setUp();
    write("x".repeat(3_000_000));
    expect(await autosave.flush()).toBe(false);
    expect(autosave.state.kind).toBe("refused");
    expect(sent).toEqual([]);
  });
});

describe("a newer version from someone else", () => {
  it("stops saving until the writer decides to save over it", async () => {
    const { autosave, sent, answers, write } = setUp();
    answers.push(refuse("changed_elsewhere"));
    write("Mine");
    await autosave.flush();
    write("Mine and more");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await autosave.flush()).toBe(false);
    expect(autosave.state.kind).toBe("conflict");
    expect(sent).toHaveLength(1);

    autosave.overwrite(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.at(-1)).toMatchObject({ body: "Mine and more", baseRevision: 2 });
    expect(autosave.state.kind).toBe("saved");
  });

  it("replaces the text only when nothing gets lost, or when the writer says so", () => {
    const { autosave, write } = setUp();
    expect(autosave.adopt(page(1, "Start"))).toBe(false);
    expect(autosave.adopt(page(2, "Theirs"))).toBe(true);
    write("Mine");
    expect(autosave.adopt(page(3, "Theirs again"))).toBe(false);
    expect(autosave.adopt(page(3, "Theirs again"), true)).toBe(true);
    expect(autosave.isUnsaved()).toBe(false);
  });
});

describe("a window that closes", () => {
  it("sends short text along, and stays open for text no browser would deliver", () => {
    const short = setUp();
    expect(short.autosave.saveLast()).toBe(true);
    short.write("One");
    expect(short.autosave.saveLast()).toBe(true);
    expect(short.sent).toMatchObject([{ body: "One", isLast: true }]);

    const long = setUp();
    long.write("ü".repeat(31_000));
    expect(long.autosave.saveLast()).toBe(false);
    expect(long.sent).toMatchObject([{ isLast: false }]);
  });

  it("stays open while nobody knows what became of the last save", async () => {
    const { autosave, answers, write } = setUp();
    answers.push(unplug);
    write("One");
    await autosave.flush();
    expect(autosave.saveLast()).toBe(false);
  });
});

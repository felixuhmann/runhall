import { randomUUID } from "node:crypto";
import type { MacCall, ThreadModel } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { withoutNote } from "../agents/notes.rules.ts";
import { sessionOf } from "../runs/history.rules.ts";
import type { Saved } from "../runs/runs.schemas.ts";
import { macCard, macTitle } from "./call-card.rules.ts";
import { macAllowed, macWaiting } from "./calls.text.ts";

const call = (tool: string, input: MacCall["input"], more: Partial<MacCall> = {}): MacCall => ({
  tool,
  input,
  platform: "macos",
  isMasked: false,
  isCut: false,
  ...more,
});

const patch = (changes: Array<Record<string, string>>) => call("apply_patch", { changes });

const HERE = "~/.runhall/devices/1/threads/2";
const card = (input: MacCall["input"], folder: string | null = null) =>
  macCard({ ...call("exec_command", input), folder }, HERE).content;
const patchCard = (changes: Array<Record<string, string>>) =>
  macCard({ ...patch(changes), folder: null }, HERE).content;

describe("a call on the computer of the person", () => {
  it.each<[MacCall, string]>([
    [call("Bash", { command: "git status" }), "Run git status"],
    [call("Bash", { command: "one\ntwo" }), "Run one…"],
    [call("Read", { file_path: "/Users/mira/offer.txt" }), "Read offer.txt"],
    [
      call("Edit", { file_path: "offer.txt", old_string: "a", new_string: "b" }),
      "Change offer.txt",
    ],
    [call("Write", { file_path: "notes.md", content: "" }), "Write notes.md"],
    [call("WebSearch", { query: "rust" }), "Search the web for “rust”"],
    [call("NewTool", {}), "Use NewTool"],
    [call("exec_command", { command: "git status" }), "Run git status"],
    [call("view_image", { file_path: "dot.png" }), "Read dot.png"],
    [call("web_search", { query: "rust" }), "Search the web for “rust”"],
    [patch([{ change: "update", file_path: "/tmp/offer.txt", diff: "" }]), "Change offer.txt"],
    [patch([{ change: "add", file_path: "notes.md", diff: "" }]), "Write notes.md"],
    [patch([{ change: "delete", file_path: "notes.md", diff: "" }]), "Delete notes.md"],
    [patch(["a", "b"].map((it) => ({ change: "add", file_path: it, diff: "" }))), "Change 2 files"],
  ])("says in words what %o does", (made, title) => {
    expect(macTitle(made)).toBe(title);
  });

  it("shows the whole path, both sides of a change and every other field on its card", () => {
    const input = {
      new_field: { deep: 1 },
      file_path: "/Users/mira/offer.txt",
      old_string: "ten",
      new_string: "nine",
      replace_all: true,
    };
    const { title, content } = macCard(
      { ...call("Edit", input, { isCut: true }), folder: null },
      HERE,
    );
    expect(title).toBe("On your Mac: Change offer.txt");
    expect(content).toEqual({
      kind: "mac",
      platform: "macos",
      folder: HERE,
      hasPath: true,
      parts: [
        {
          fields: [
            { name: "File", value: "/Users/mira/offer.txt" },
            { name: "Every place where it stands", value: "true" },
            { name: "new_field", value: '{"deep":1}' },
          ],
          edits: [{ old: "ten", new: "nine" }],
        },
      ],
      isMasked: false,
      isCut: true,
    });
  });

  it("shows a patch like an edit, with one part for each file", () => {
    const diff =
      "@@ -1,3 +1,3 @@\n one\n-two\n+zwei\n three\n@@ -9,2 +9,3 @@\n nine\n+ten\n end\n\\ No newline at end of file\n";
    const update = { change: "update", file_path: "a", diff };
    const edits = [
      { old: "two", new: "zwei" },
      { old: "nine", new: "nine\nten" },
    ];
    const moved = {
      fields: [
        { name: "File", value: "a" },
        { name: "Moved to", value: "b" },
      ],
      edits,
    };
    expect(patchCard([{ ...update, moved_to: "b" }])).toMatchObject({
      hasPath: false,
      parts: [moved],
    });
    expect(patchCard([{ change: "add", file_path: "/tmp/c", diff: "new\n" }])).toMatchObject({
      hasPath: true,
      parts: [
        {
          fields: [
            { name: "File", value: "/tmp/c" },
            { name: "Text", value: "new\n" },
          ],
          edits: [],
        },
      ],
    });
    expect(patchCard([{ change: "delete", file_path: "d", diff: "old\n" }])).toMatchObject({
      parts: [
        { fields: [{ name: "Removed file", value: "d" }], edits: [{ old: "old\n", new: "" }] },
      ],
    });
    expect(
      patchCard([
        { ...update, moved_to: "b" },
        { change: "add", file_path: "c", diff: "new\n" },
        { change: "delete", file_path: "d", diff: "old\n" },
        // Something at the start has no line before it.
        { ...update, file_path: "e", diff: "@@ -1,1 +1,2 @@\n+zero\n one\n" },
      ]),
    ).toMatchObject({
      hasPath: false,
      parts: [
        moved,
        {
          fields: [
            { name: "New file", value: "c" },
            { name: "Text", value: "new\n" },
          ],
          edits: [],
        },
        { fields: [{ name: "Removed file", value: "d" }], edits: [{ old: "old\n", new: "" }] },
        {
          fields: [{ name: "File", value: "e" }],
          edits: [{ old: "one", new: "zero\none" }],
        },
      ],
    });
  });

  it("gives characters that nobody can see a name", () => {
    const { title, content } = macCard(
      { ...call("Bash", { command: "rm \u202Ea\u200B\tb\nc" }), folder: "/tmp/\u202Ea" },
      HERE,
    );
    expect(title).toBe("On your Mac: Run rm \\u{202e}a\\u{200b}\tb…");
    expect(content).toMatchObject({
      folder: String.raw`/tmp/\u{202e}a`,
      hasPath: false,
      parts: [{ fields: [{ value: "rm \\u{202e}a\\u{200b}\tb\nc" }] }],
    });
  });

  it("does not say that a command stays in the folder when it asks for another place", () => {
    expect(card({ command: "ls", write: ".\nsub" })).toMatchObject({
      hasPath: false,
      folder: HERE,
      parts: [{ fields: [{}, { name: "May change", value: "The folder of this thread\nsub" }] }],
    });
    expect(card({ command: "cat /a", read: ".\n/a" })).toMatchObject({ hasPath: true });
    // Where it runs still counts when that is another folder.
    expect(card({ command: "cat /a", read: "/a" }, "/b")).toMatchObject({
      hasPath: false,
      folder: "/b",
    });
  });

  it("tells the model exactly what to repeat, and that parts are left out", () => {
    const input = { command: "touch a" };
    const words = (more: Partial<MacCall>) =>
      macAllowed({ step: 3, call: 2 }, "Mira", call("Bash", input, more), true);
    expect(words({})).toContain("Mira allowed call 2 in step 3 (Bash)");
    expect(words({})).toContain('{"command":"touch a"}');
    expect(words({})).not.toContain("left out");
    expect(words({ isMasked: true })).toContain("left out");
    expect(macAllowed({ step: 3, call: 2 }, "Mira", call("Bash", input), false)).toBe(
      "Note from Runhall, not from a person: Mira allowed call 2 in step 3 (Bash). Nothing was done yet.",
    );
    expect(macWaiting({ step: 3, call: 2 }, "/tmp/other")).toContain("in step 3, in /tmp/other.");
  });
});

describe("the session that a turn goes on with", () => {
  const model: ThreadModel = { deviceId: randomUUID(), harness: "claude", model: "sonnet" };
  const step = (
    position: number,
    session: string | null,
    on: ThreadModel = model,
    note: number | null = null,
  ): Saved => {
    const rest = {
      messages: [],
      instructions: 1,
      note,
      seen: 1,
      tokens: { input: 1, output: 1 },
      cost: null,
      milliseconds: 1,
      claim: 1,
    };
    const content = "deviceId" in on ? { ...rest, ...on, session } : { ...rest, ...on };
    return { position, event: { kind: "step", content } };
  };
  const stopped: Saved = {
    position: 9,
    event: { kind: "stopped", content: { text: "Half", command: null } },
  };
  const now = { runId: randomUUID(), claim: 1 };
  const own = (rows: Array<Saved>, runId = now.runId) => rows.map((row) => ({ ...row, runId }));
  it("is that of the last answer, and none after anything that the harness does not know", () => {
    expect(sessionOf(own([]), now, model, null)).toBeNull();
    expect(sessionOf(own([step(1, "a"), step(2, "b")]), now, model, null)).toBe("b");
    expect(sessionOf(own([step(1, "a"), step(2, null)]), now, model, null)).toBeNull();
    expect(sessionOf(own([step(1, "a"), stopped]), now, model, null)).toBeNull();
    expect(sessionOf(own([step(1, "a")]), now, { ...model, model: "opus" }, null)).toBeNull();
    expect(
      sessionOf(own([step(1, "a")]), now, { ...model, deviceId: randomUUID() }, null),
    ).toBeNull();
    const server: ThreadModel = { connectionId: randomUUID(), model: "sonnet" };
    expect(sessionOf(own([step(1, "a"), step(2, null, server)]), now, model, null)).toBeNull();
  });

  it("is gone once something after that answer was lost, failed or happened elsewhere", () => {
    const waited: Saved = {
      position: 9,
      event: { kind: "waited", content: { deviceId: randomUUID(), hasStarted: false } },
    };
    const before = own([step(1, "a")], randomUUID());
    const next = { runId: now.runId, claim: 1 };
    expect(sessionOf(before, next, model, null)).toBe("a");
    expect(sessionOf([...before, ...own([waited])], { ...next, claim: 2 }, model, null)).toBeNull();
    // The worker that had the run was lost.
    expect(sessionOf(before, { ...next, claim: 2 }, model, null)).toBeNull();
    // A run in between ended before the harness heard of it.
    const words = {
      text: "Go",
      by: "",
      for: null,
      routineId: null,
      delegateTo: null,
      files: [],
      skills: [],
    };
    const said = { ...stopped, event: { kind: "question" as const, content: words } };
    expect(sessionOf([...before, ...own([said], randomUUID())], next, model, null)).toBeNull();
  });

  it("does not know a note about the person that is another one now, or none", () => {
    const knows = step(1, "a", model, 5);
    expect(sessionOf(own([knows]), now, model, 5)).toBe("a");
    expect(sessionOf(own([knows]), now, model, 6)).toBeNull();
    expect(sessionOf(own([knows]), now, model, null)).toBeNull();
    // Clearing it leaves no trace of the note in the step.
    const cleared = { ...knows, event: withoutNote(knows.event) };
    expect(sessionOf(own([cleared]), now, model, null)).toBeNull();
    const other = step(1, "a");
    expect(sessionOf(own([{ ...other, event: withoutNote(other.event) }]), now, model, null)).toBe(
      "a",
    );
  });
});

import type { Change, Conversation } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { mira, search, step, first, second, at, messages } from "./conversations.fixtures.ts";
import { summaryOf } from "./summary.ts";
import { changeName } from "./work-text.ts";

const threads = (query: string | null, found: number | null = 2) => ({
  kind: "threads" as const,
  query,
  found,
  hasMore: false,
});

const done = (position: number, change: Change) => ({
  kind: "result" as const,
  position,
  change,
});

describe("what agents do in other threads", () => {
  const research = "cccccccc-6f0c-4d0e-9d3b-0a4a3c1f7e11";
  const thread = { id: second.id, title: "Supplier prices", agentId: research };
  const looked = (isDone = true) => ({
    kind: "thread" as const,
    thread: isDone ? thread : null,
    isDone,
  });
  const wrote = (isNew: boolean, to: typeof thread | null = thread) => ({
    kind: "thread" as const,
    isNew,
    thread: to,
  });
  it("sums it up and says what happens now", () => {
    const work = [
      step(2, { lookups: [search, threads("prices"), looked(), looked()] }),
      ...[wrote(false), wrote(false), wrote(true), wrote(false, null)].map((it) => done(3, it)),
    ];
    expect(summaryOf(work)).toBe(
      "Searched 2 times, read 1 thread, wrote to 1 thread, and started 1 thread",
    );
    expect(at({ command: null, text: "", lookups: [threads("prices", null)] })).toBe(
      "Searching threads for “prices”",
    );
    expect(at({ command: null, text: "", lookups: [threads(null, null)] })).toBe(
      "Looking through threads",
    );
    expect(at({ command: null, text: "", lookups: [looked(false)] })).toBe("Opening a thread");
  });

  it.each([
    [wrote(false), "Wrote to “Supplier prices”"],
    [wrote(true), "Started “Supplier prices”"],
    [wrote(false, null), "Could not write to a thread"],
    [wrote(true, null), "Could not start a thread"],
  ])("names what became of a call", (change, name) => {
    expect(changeName(change, null, "Forma")).toBe(name);
  });

  it("keeps for whom an agent wrote, and that its note is for nobody", () => {
    const words = { by: research, for: mira, text: "June is ready." };
    const events: Conversation["events"] = [
      { position: 1, kind: "question", delegateTo: null, files: [], skills: [], ...words },
      step(2, { text: "Thanks." }),
      { position: 3, kind: "note", to: [], files: [], ...words },
    ];
    expect(messages(events, { status: "complete" })).toMatchObject([
      { role: "user", by: research, for: mira },
      { role: "assistant", text: "Thanks." },
      { role: "user", by: research, for: mira, to: [] },
    ]);
  });
});

const savedCustomer = (did: "created" | "changed", kind: "company" | "contact", id: string) => ({
  kind: "customer" as const,
  did,
  text: "Saved.",
  customer: { kind, id, name: "Northstar" },
});

describe("what agents do with customers", () => {
  const northstar = { id: first.id, name: "Northstar" };
  const ren = { id: second.id, name: "Ren Ito" };
  const looked = { kind: "customers" as const, query: null, filter: ["Prospect"], found: null };
  const read = { kind: "customer" as const, isDone: true };

  it("sums it up, with each company and contact once", () => {
    const item = { kind: "company" as const, ...northstar };
    const work = [
      step(2, {
        lookups: [
          { ...looked, of: "company" },
          { ...read, of: "company", customer: northstar },
          { ...read, of: "contact", customer: ren },
          { ...read, of: "contact", customer: { ...ren, id: first.id } },
        ],
      }),
      ...[
        savedCustomer("created", "contact", ren.id),
        savedCustomer("changed", "company", northstar.id),
        savedCustomer("changed", "company", northstar.id),
        { ...savedCustomer("changed", "contact", ren.id), customer: null },
        { kind: "label" as const, text: "Created it.", isDone: true },
        { kind: "trash" as const, did: "trashed" as const, text: "Moved it.", item },
        { kind: "trash" as const, did: "restored" as const, text: "No.", item: null },
      ].map((it) => done(3, it)),
    ];
    expect(summaryOf(work)).toBe(
      "Searched once, read 1 company, read 2 contacts, created 1 contact, changed 1 company, created 1 label, and moved 1 item to Trash",
    );
  });

  it.each([
    [{ ...looked, of: "company" as const }, "Looking through companies · Prospect"],
    [
      { ...looked, of: "contact" as const, query: "ren", filter: [] },
      "Searching contacts for “ren”",
    ],
    [{ ...read, of: "company" as const, customer: null, isDone: false }, "Opening a company"],
  ])("says what happens now", (lookup, says) => {
    expect(at({ command: null, text: "", lookups: [lookup] })).toBe(says);
  });
});

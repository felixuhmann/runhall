import type { EventStart, PauseReason, RoutineEvent, When } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { eventOf, fits, isAwaited, startFor } from "./happenings.rules.ts";
import type { Noted, Standing } from "./happenings.rules.ts";

const now = new Date("2027-01-07T12:00:00.000Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const nothing: Noted = {
  source: "work_event",
  id: "it",
  at: now,
  kind: null,
  about: null,
  isAdded: false,
  status: null,
  stage: null,
  project: null,
  assignee: null,
  owner: null,
  label: null,
  labels: [],
};
const about = (subject: Noted["about"], kind: string | null, more: Partial<Noted> = {}): Noted => ({
  ...nothing,
  about: subject,
  kind,
  ...more,
});

describe("what happened", () => {
  it.each<[RoutineEvent | null, Noted]>([
    ["deal_added", about("deal", "created")],
    ["deal_added", about("deal", "imported", { isAdded: true })],
    [null, about("deal", "imported")],
    ["deal_moved", about("deal", "stage")],
    ["deal_won", about("deal", "won")],
    ["deal_lost", about("deal", "lost")],
    [null, about("deal", "reopened")],
    [null, about("deal", "label", { isAdded: true })],
    ["issue_added", about("issue", null, { source: "issue_revision" })],
    ["issue_moved", about("issue", "status")],
    ["issue_labeled", about("issue", "label", { isAdded: true })],
    [null, about("issue", "label")],
    [null, about("issue", "priority")],
    ["comment_added", about("issue", null, { source: "issue_comment" })],
    ["comment_added", about("company", "comment", { source: "sales_activity" })],
    [null, about("deal", "call", { source: "sales_activity" })],
    ["contact_added", about("contact", "created")],
    ["contact_added", about("contact", "imported", { isAdded: true })],
    [null, about("contact", "imported")],
    [null, about("company", "created")],
    // Deleted meanwhile, or about a project.
    [null, about(null, "created")],
    [null, about(null, null, { source: "issue_comment" })],
  ])("is %s", (event, noted) => {
    expect(eventOf(noted)).toBe(event);
  });
});

const named = (id: string) => ({ id, name: id });
const moves = (only: object) => ({ on: "event", event: "issue_moved", only }) as EventStart;
describe("a start", () => {
  const issue = about("issue", "status", {
    status: "done",
    project: "website",
    assignee: "mira",
    labels: ["bug", "big"],
  });

  it("fits when all of its filter does", () => {
    expect(fits(moves({}), "issue_moved", issue)).toBe(true);
    const all = {
      status: "done",
      project: named("website"),
      assignee: named("mira"),
      label: named("big"),
    };
    expect(fits(moves(all), "issue_moved", issue)).toBe(true);
    for (const other of [
      { status: "todo" },
      { project: named("app") },
      { assignee: named("jay") },
      { label: named("small") },
    ]) {
      expect(fits(moves({ ...all, ...other }), "issue_moved", issue)).toBe(false);
    }
    expect(fits(moves({}), "issue_added", issue)).toBe(false);
  });

  it("fits a deal by what it got and a comment by what it is on", () => {
    const moved: EventStart = {
      on: "event",
      event: "deal_moved",
      only: { stage: named("negotiation"), owner: named("jay") },
    };
    const deal = about("deal", "stage", { stage: "negotiation", owner: "jay" });
    expect(fits(moved, "deal_moved", deal)).toBe(true);
    expect(fits(moved, "deal_moved", { ...deal, owner: null })).toBe(false);
    const said: EventStart = { on: "event", event: "comment_added", only: { about: "company" } };
    expect(fits(said, "comment_added", about("company", "comment"))).toBe(true);
    expect(fits(said, "comment_added", about("deal", "comment"))).toBe(false);
  });

  it("waits for a label that an issue gets, also when it is added with it", () => {
    const labeled: EventStart = {
      on: "event",
      event: "issue_labeled",
      only: { label: named("bug") },
    };
    // It has another label too, which it had before.
    const given = { ...issue, label: "big" };
    expect(fits(labeled, "issue_labeled", given)).toBe(false);
    expect(fits(labeled, "issue_labeled", { ...given, label: "bug" })).toBe(true);
    expect(fits(labeled, "issue_added", issue)).toBe(true);
    expect(fits({ ...labeled, only: {} }, "issue_added", { ...issue, labels: [] })).toBe(false);
  });

  it("is one of several, beside times", () => {
    const friday: When = {
      on: "time",
      days: { week: ["friday"] },
      times: { at: ["16:00"] },
      timeZone: "UTC",
    };
    const won: EventStart = { on: "event", event: "deal_won", only: {} };
    expect(isAwaited([friday], "deal_won", about("deal", "won"))).toBe(false);
    expect(isAwaited([friday, won], "deal_won", about("deal", "won"))).toBe(true);
  });
});

describe("a routine that waits for it", () => {
  const standing: Standing = {
    state: "on",
    listensSince: minutesAgo(600),
    isForSomeone: true,
    held: null,
    isFree: true,
    starts: [],
  };
  const won = { id: "it", at: minutesAgo(1) };
  const next = (more: Partial<Standing>, noted = won) =>
    startFor(noted, { ...standing, ...more }, now);
  const starts = (count: number, minutes: number, isLimit = false) =>
    Array.from({ length: count }, (_, index) => ({
      id: `${minutes}-${index}-${String(isLimit)}`,
      at: minutesAgo(minutes),
      isLimit,
    }));

  it("begins once, and only when it was on then", () => {
    expect(next({})).toEqual({ does: "begin" });
    expect(next({ starts: [{ ...won, isLimit: false }] })).toEqual({ does: "nothing" });
    expect(next({ state: "paused" })).toEqual({ does: "nothing" });
    expect(next({ state: "finished" })).toEqual({ does: "nothing" });
    expect(next({ listensSince: minutesAgo(0) })).toEqual({ does: "nothing" });
  });

  it("begins 20 times in an hour, and says once that there was more", () => {
    const limit = { does: "end", outcome: { kind: "missed", because: "limit" } };
    expect(next({ starts: starts(19, 30) })).toEqual({ does: "begin" });
    expect(next({ starts: starts(20, 30) })).toEqual(limit);
    // Those that wait for its thread count too.
    expect(next({ starts: [...starts(15, 30), ...starts(5, 10)], isFree: false })).toEqual(limit);
    expect(next({ starts: starts(20, 120), isFree: false })).toEqual({ does: "wait" });
    expect(next({ starts: [...starts(20, 30), ...starts(1, 20, true)] })).toEqual({
      does: "nothing",
    });
    // An hour before it happened, and not before a worker looks.
    expect(next({ starts: [...starts(20, 61), ...starts(1, 61, true)] })).toEqual({
      does: "begin",
    });
    expect(next({ starts: starts(20, 60) })).toEqual(limit);
  });

  it("counts for the limit only what was before it, whatever began first", () => {
    const limit = { does: "end", outcome: { kind: "missed", because: "limit" } };
    const old = { id: "it", at: minutesAgo(120) };
    expect(next({ starts: starts(20, 0) }, old)).toEqual({ does: "begin" });
    expect(next({ starts: starts(20, 90) }, old)).toEqual({ does: "begin" });
    expect(next({ starts: starts(20, 150) }, old)).toEqual(limit);
    // Of one moment the lower ID is first, as they are taken.
    const same = (id: string) =>
      starts(20, 120).map((start, index) => ({ ...start, id: `${id}${index}` }));
    expect(next({ starts: same("a") }, old)).toEqual(limit);
    expect(next({ starts: same("z") }, old)).toEqual({ does: "begin" });
    // One line within an hour says it, also when that came later.
    const told = [...starts(20, 150), ...starts(1, 90, true)];
    expect(next({ starts: told }, old)).toEqual({ does: "nothing" });
  });

  it("waits for its thread for twelve hours", () => {
    expect(next({ isFree: false })).toEqual({ does: "wait" });
    const old = { id: "old", at: minutesAgo(12 * 60) };
    const since = minutesAgo(24 * 60);
    expect(next({ isFree: false, listensSince: since }, old)).toEqual({
      does: "end",
      outcome: { kind: "missed", because: "busy" },
    });
    expect(next({ listensSince: since }, old)).toEqual({ does: "begin" });
  });

  it("begins nothing that has no chance", () => {
    const by: PauseReason = "model_removed";
    expect(next({ held: { by, isOver: true } })).toEqual({ does: "pause", because: by });
    expect(next({ held: { by, isOver: false } })).toEqual({
      does: "end",
      outcome: { kind: "skipped", reason: by },
    });
    expect(next({ isForSomeone: false, held: { by, isOver: true } })).toEqual({
      does: "end",
      outcome: { kind: "missed", because: "access" },
    });
  });
});

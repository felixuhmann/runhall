import { describe, expect, it } from "vite-plus/test";
import { eventInWords, isGone } from "./event-start.ts";
import type { EventStart } from "./event-start.ts";
import { happenedInWords } from "./happened.ts";
import type { Happened } from "./happened.ts";
import { when, whens } from "./routine.ts";
import { nextTime, whensInWords } from "./time.ts";

const called = (name: string | null) => ({ id: "4d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11", name });

describe("a start by an event", () => {
  it.each<[EventStart, string]>([
    [{ on: "event", event: "deal_added", only: {} }, "When a deal is added"],
    [
      {
        on: "event",
        event: "deal_added",
        only: { stage: called("Lead"), label: called("Big"), owner: called("Ana") },
      },
      "When a deal of Ana with the label Big is added in Lead",
    ],
    [{ on: "event", event: "deal_moved", only: {} }, "When a deal changes its stage"],
    [
      { on: "event", event: "deal_moved", only: { stage: called("Negotiation") } },
      "When a deal moves to Negotiation",
    ],
    [{ on: "event", event: "deal_won", only: {} }, "When a deal is won"],
    [
      { on: "event", event: "deal_lost", only: { owner: called("Ana") } },
      "When a deal of Ana is lost",
    ],
    [
      { on: "event", event: "issue_added", only: { project: called("Website"), status: "todo" } },
      "When an issue in the project Website is added as To do",
    ],
    [{ on: "event", event: "issue_moved", only: {} }, "When an issue changes its status"],
    [
      {
        on: "event",
        event: "issue_moved",
        only: { status: "done", assignee: called("Ana"), label: called("Bug") },
      },
      "When an issue for Ana with the label Bug moves to Done",
    ],
    [{ on: "event", event: "issue_labeled", only: {} }, "When an issue gets a label"],
    [
      { on: "event", event: "issue_labeled", only: { label: called("Bug") } },
      "When an issue gets the label Bug",
    ],
    [{ on: "event", event: "comment_added", only: {} }, "When someone comments"],
    [
      { on: "event", event: "comment_added", only: { about: "deal" } },
      "When someone comments on a deal",
    ],
    [
      { on: "event", event: "comment_added", only: { about: "issue", project: called("Website") } },
      "When someone comments on an issue in the project Website",
    ],
    [
      { on: "event", event: "contact_added", only: { owner: called("Ana") } },
      "When a contact of Ana is added",
    ],
  ])("reads %j back", (start, words) => {
    expect(when.parse(start)).toEqual(start);
    expect(eventInWords(start)).toBe(words);
  });

  it("refuses a filter that the event does not have", () => {
    for (const start of [
      { on: "event", event: "deal_won", only: { stage: called("Lead") } },
      { on: "event", event: "contact_added", only: { label: called("Bug") } },
      { on: "event", event: "deal_added" },
      // Only an issue is in a project.
      { on: "event", event: "comment_added", only: { about: "deal", project: called("Website") } },
      { on: "event", event: "comment_added", only: { about: "company", project: called("App") } },
      { on: "event", event: "comment_added", only: { about: "issue", status: "done" } },
    ]) {
      expect(when.safeParse(start).success).toBe(false);
    }
  });

  it("stands beside times and has no next one itself", () => {
    const event = { on: "event", event: "deal_won", only: {} } as const;
    const once = { on: "once", at: "2027-01-07T09:00", timeZone: "UTC" } as const;
    const now = new Date("2027-01-01T00:00:00Z");
    expect(nextTime(whens.parse([event]), now)).toBeNull();
    expect(nextTime(whens.parse([event, once]), now)).toEqual(new Date("2027-01-07T09:00:00Z"));
    expect(whensInWords([once, event])).toBe("Once, on Thu 7 Jan at 09:00 · When a deal is won");
  });

  it("is gone with what it names", () => {
    const start = { on: "event", event: "issue_labeled" } as const;
    const gone: EventStart = { ...start, only: { label: called(null) } };
    expect(isGone({ ...start, only: { label: called("Bug") } })).toBe(false);
    expect(isGone(gone)).toBe(true);
    expect(eventInWords(gone)).toBe("When an issue gets the label (deleted)");
  });
});

/** As Jay did it, from Lead. */
const words = (event: Happened["event"], subject: Happened["subject"], to: string | null = null) =>
  happenedInWords({
    event,
    subject,
    to,
    at: "2027-01-01T00:00:00.000Z",
    by: "Jay",
    from: "Lead",
    text: null,
  });

it("says what happened", () => {
  const deal = { kind: "deal", id: called("").id, name: "Harbor" } as const;
  const issue = { kind: "issue", key: "FOR-12", title: "Fix the door" } as const;
  expect(words("deal_added", deal)).toBe("Jay added the deal Harbor");
  expect(words("deal_moved", deal, "Won over")).toBe(
    "Jay moved the deal Harbor from Lead to Won over",
  );
  expect(words("deal_won", deal)).toBe("Jay won the deal Harbor");
  expect(words("deal_lost", deal)).toBe("Jay lost the deal Harbor");
  expect(words("issue_added", issue)).toBe("Jay added FOR-12 Fix the door");
  expect(words("issue_labeled", issue, "Bug")).toBe("Jay put the label Bug on FOR-12 Fix the door");
  expect(words("comment_added", issue)).toBe("Jay commented on FOR-12 Fix the door");
});

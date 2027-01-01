import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { formatLeft, snoozeChoices, toLocalInput, whyNotUntil } from "./snooze.ts";

/** Node knows some zones by another name. */
const nameOf = (timeZone?: string) =>
  new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone;

/** The browser uses the zone of its computer, and so does this process. */
const inZone = (zone: string) => {
  vi.stubEnv("TZ", zone);
  expect(nameOf()).toBe(nameOf(zone));
};
afterEach(() => {
  vi.unstubAllEnvs();
});

const choices = (now: string) =>
  snoozeChoices(new Date(now)).map(({ label, until }) => [label, until.toISOString().slice(0, 16)]);

describe("the choices to snooze", () => {
  it.each([
    [
      "a Friday morning",
      "2027-01-08T08:10:00Z",
      [
        ["1 hour", "2027-01-08T09:10"],
        ["3 hours", "2027-01-08T11:10"],
        ["This evening", "2027-01-08T17:00"],
        ["Tomorrow", "2027-01-09T08:00"],
        ["Monday", "2027-01-11T08:00"],
      ],
    ],
    [
      "a Sunday evening",
      "2027-01-10T18:30:00Z",
      [
        ["1 hour", "2027-01-10T19:30"],
        ["3 hours", "2027-01-10T21:30"],
        ["Tomorrow", "2027-01-11T08:00"],
      ],
    ],
    [
      "a Monday afternoon",
      "2027-01-11T15:00:00Z",
      [
        ["1 hour", "2027-01-11T16:00"],
        ["This evening", "2027-01-11T17:00"],
        ["3 hours", "2027-01-11T18:00"],
        ["Tomorrow", "2027-01-12T08:00"],
        ["Monday", "2027-01-18T08:00"],
      ],
    ],
    [
      "the evening before summer time, which begins on Sunday at 2:00",
      "2027-03-27T18:00:00Z",
      [
        ["1 hour", "2027-03-27T19:00"],
        ["3 hours", "2027-03-27T21:00"],
        ["Tomorrow", "2027-03-28T07:00"],
        ["Monday", "2027-03-29T07:00"],
      ],
    ],
    [
      "the evening before it ends",
      "2027-10-30T17:00:00Z",
      [
        ["1 hour", "2027-10-30T18:00"],
        ["3 hours", "2027-10-30T20:00"],
        ["Tomorrow", "2027-10-31T08:00"],
        ["Monday", "2027-11-01T08:00"],
      ],
    ],
  ])("on %s in Vienna", (_, now, expected) => {
    inZone("Europe/Vienna");
    expect(choices(now)).toEqual(expected);
  });

  it("count hours that pass, also when the clocks change in the evening", () => {
    inZone("America/Nuuk");
    // 21:30 on the Saturday. At 22:00 the clocks go to 23:00.
    expect(choices("2027-03-27T23:30:00Z")).toEqual([
      ["1 hour", "2027-03-28T00:30"],
      ["3 hours", "2027-03-28T02:30"],
      ["Tomorrow", "2027-03-28T10:00"],
      ["Monday", "2027-03-29T10:00"],
    ]);
  });
});

it.each([
  ["2027-01-08T16:30:00Z", "5:30 PM"],
  ["2027-01-09T08:00:00Z", "Sat 9:00 AM"],
  ["2027-01-14T22:59:00Z", "Thu 11:59 PM"],
  ["2027-01-15T08:00:00Z", "Jan 15, 9:00 AM"],
])("shows %s as %s", async (until, text) => {
  inZone("Europe/Vienna");
  // The formats take the zone that is set while the file loads.
  vi.resetModules();
  const { formatUntil } = await import("./snooze.ts");
  expect(formatUntil(until, new Date("2027-01-08T08:10:00Z")).replaceAll(" ", " ")).toBe(text);
});

it.each([
  [-5, "1m"],
  [61, "2m"],
  [59 * 60 + 1, "1h"],
  [3 * 3600, "3h"],
  [47 * 3600, "2d"],
])("says how long %i seconds are", (seconds, text) => {
  expect(formatLeft(new Date(seconds * 1000).toISOString(), 0)).toBe(text);
});

it("fills the field for a time with the local one", () => {
  inZone("Europe/Vienna");
  expect(toLocalInput(new Date("2027-07-05T07:00:00Z"))).toBe("2027-07-05T09:00");
  expect(new Date("2027-07-05T09:00").toISOString()).toBe("2027-07-05T07:00:00.000Z");
});

it("takes only a time that is still to come", () => {
  const now = new Date("2027-01-08T08:10:00Z");
  expect(whyNotUntil(new Date(""), now)).toBe("Choose a day and a time.");
  expect(whyNotUntil(now, now)).toBe("This time has passed. Choose a later one.");
  expect(whyNotUntil(new Date("2027-01-08T08:11:00Z"), now)).toBeUndefined();
});

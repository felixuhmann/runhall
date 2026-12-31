import { expect, it } from "vite-plus/test";
import { explain } from "@/lib/api/explain";
import { Refusal } from "@/lib/api/refusal";
import { formatAge, formatAgo, formatClock, formatDayAndTime } from "@/lib/format/time";

it.each([
  [-5, "just now", "now"],
  [59, "just now", "now"],
  [60, "1 minute ago", "1m"],
  [2 * 3600, "2 hours ago", "2h"],
  [47 * 3600, "1 day ago", "1d"],
  [15 * 24 * 3600, "2 weeks ago", "15d"],
  [800 * 24 * 3600, "2 years ago", "800d"],
])("says that %i seconds have passed", (seconds, text, short) => {
  const instant = "2026-12-25T10:00:00.000Z";
  const now = Date.parse(instant) + seconds * 1000;
  expect([formatAgo(instant, now), formatAge(instant, now)]).toEqual([text, short]);
});

it.each([
  ["2027-01-01T08:30", "Today, 08:30"],
  ["2027-01-02T00:05", "Tomorrow, 00:05"],
  ["2026-12-31T23:59", "Yesterday, 23:59"],
  ["2027-01-08T16:00", "Fri 8 Jan, 16:00"],
])("names the day of %s in the time of the reader", (at, text) => {
  const now = new Date("2027-01-01T12:00");
  expect(formatDayAndTime(new Date(at).toISOString(), now)).toBe(text);
});

it.each([
  [999, "0:00"],
  [83_000, "1:23"],
  [600_000, "10:00"],
])("shows %i milliseconds as a clock", (milliseconds, text) => {
  expect(formatClock(milliseconds)).toBe(text);
});

it("names who cannot open a thread when words for them were not sent", () => {
  const refused = new Refusal("not_a_reader", { people: ["Ana Berg", "Alex"] });
  expect(explain(refused)).toBe(
    "Ana Berg and Alex cannot open this thread, so this was not sent. Write the whole name of someone who can, or leave out the @.",
  );
});

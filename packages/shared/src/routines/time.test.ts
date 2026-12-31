import { describe, expect, it } from "vite-plus/test";
import { routineSettings } from "./routine.ts";
import type { StartDays, Times, When } from "./routine.ts";
import { lastCome, nextTime, runsInWords, timeAfter, whensInWords, zoneInWords } from "./time.ts";

const weekdays: StartDays = { week: ["monday", "tuesday", "wednesday", "thursday", "friday"] };
const everyDay: StartDays = { week: [...(weekdays.week ?? []), "saturday", "sunday"] };
const start = (days: StartDays, times: Times, timeZone = "Europe/Vienna"): When => ({
  on: "time",
  days,
  times,
  timeZone,
});

/** Every start after one moment and up to another, each asked for with the one before it. */
function between(all: Array<When>, from: string, to: string): Array<string> {
  const found = [];
  let next = nextTime(all, new Date(from));
  while (next && next <= new Date(to)) {
    found.push(next.toISOString().slice(0, 16));
    next = nextTime(all, next);
  }
  return found;
}

// Expected times come from calendars and the rules of each time zone, never from the code.
describe("weekdays at 09:00 through 2027", () => {
  it.each([
    // Vienna is one hour ahead, and two from 28 March to 31 October.
    ["Europe/Vienna", "08:00", "2027-03-29T07:00", "2027-11-01T08:00"],
    // New York is five hours behind, and four from 14 March to 7 November.
    ["America/New_York", "14:00", "2027-03-15T13:00", "2027-11-08T14:00"],
    // Lisbon has the time of UTC, and is one hour ahead from 28 March to 31 October.
    ["Europe/Lisbon", "09:00", "2027-03-29T08:00", "2027-11-01T09:00"],
  ])("%s", (timeZone, winter, firstOfSummer, firstOfWinter) => {
    const starts = between(
      [start(weekdays, { at: ["09:00"] }, timeZone)],
      "2027-01-01T00:00Z",
      "2027-12-31T23:59Z",
    );
    // The year begins and ends with a Friday: 52 weeks and one day more.
    expect(starts).toHaveLength(261);
    expect([starts[0], starts.at(-1)]).toEqual([`2027-01-01T${winter}`, `2027-12-31T${winter}`]);
    const summer = starts.filter((at) => at >= firstOfSummer && at < firstOfWinter);
    expect(summer[0]).toBe(firstOfSummer);
    expect(new Set(summer.map((at) => at.slice(11)))).toEqual(new Set([firstOfSummer.slice(11)]));
    const others = starts.filter((at) => !summer.includes(at));
    expect(others).toContain(firstOfWinter);
    expect(new Set(others.map((at) => at.slice(11)))).toEqual(new Set([winter]));
  });

  it("Australia/Lord_Howe, whose clocks change by half an hour", () => {
    // Eleven hours ahead, and ten and a half from 4 April to 3 October.
    const starts = between(
      [start(weekdays, { at: ["09:00"] }, "Australia/Lord_Howe")],
      "2026-12-31T13:00Z",
      "2027-12-31T12:59Z",
    );
    expect(starts).toHaveLength(261);
    expect(starts.slice(0, 2)).toEqual(["2026-12-31T22:00", "2027-01-03T22:00"]);
    const winter = starts.filter((at) => at.endsWith("22:30"));
    expect([winter[0], winter.at(-1)]).toEqual(["2027-04-04T22:30", "2027-09-30T22:30"]);
    expect(winter).toHaveLength(130);
    expect(starts.filter((at) => at.endsWith("22:00"))).toHaveLength(131);
  });
});

it("keeps 09:00 in Vienna over both changes of the clocks", () => {
  const all = [start(weekdays, { at: ["09:00"] })];
  expect(between(all, "2027-03-25T12:00Z", "2027-03-30T12:00Z")).toEqual([
    "2027-03-26T08:00",
    "2027-03-29T07:00",
    "2027-03-30T07:00",
  ]);
  expect(between(all, "2027-10-28T12:00Z", "2027-11-02T12:00Z")).toEqual([
    "2027-10-29T07:00",
    "2027-11-01T08:00",
    "2027-11-02T08:00",
  ]);
});

describe("each day at a time that clocks skip once and show twice once", () => {
  it.each([
    ["Europe/Vienna", "02:30", "2027-03-28T01:30", "2027-10-31T00:30"],
    ["America/New_York", "02:30", "2027-03-14T07:30", null],
    ["America/New_York", "01:30", null, "2027-11-07T05:30"],
    ["Europe/Lisbon", "01:30", "2027-03-28T01:30", "2027-10-31T00:30"],
    ["Australia/Lord_Howe", "02:15", "2027-10-02T15:45", null],
    ["Australia/Lord_Howe", "01:45", null, "2027-04-03T14:45"],
  ])("%s at %s", (timeZone, at, moved, first) => {
    const from = new Date("2026-12-31T12:00Z");
    const all = [start(everyDay, { at: [at] }, timeZone)];
    const starts = between(all, from.toISOString(), "2027-12-31T12:00Z");
    expect(starts).toHaveLength(365);
    expect(starts).toEqual([...new Set(starts)].toSorted());
    const special = [moved, first].filter((each) => each !== null);
    const thoseDays = new Set(special.map((each) => each.slice(0, 10)));
    expect(starts.filter((each) => thoseDays.has(each.slice(0, 10)))).toEqual(special);
  });
});

it.each([
  // Three days have 288 quarters of an hour. Clocks skip four of them, or two on Lord Howe.
  ["Europe/Vienna", "2027-03-26T23:00Z", "2027-03-29T21:59Z", 284],
  ["Australia/Lord_Howe", "2027-10-01T13:30Z", "2027-10-04T12:59Z", 286],
  // What they show twice counts once.
  ["Europe/Vienna", "2027-10-29T22:00Z", "2027-11-01T22:59Z", 288],
  ["America/New_York", "2027-11-06T04:00Z", "2027-11-09T04:59Z", 288],
])("in %s, every 15 minutes from %s to %s", (timeZone, from, to, count) => {
  const justBefore = new Date(Date.parse(from) - 1).toISOString();
  const before = process.threadCpuUsage();
  const starts = between(
    [start(everyDay, { every: 15, from: "00:00", to: "23:59" }, timeZone)],
    justBefore,
    to,
  );
  // Microseconds. It works out 288 times, which takes about two seconds.
  expect(process.threadCpuUsage(before).user).toBeLessThan(10_000_000);
  expect(starts).toHaveLength(count);
  const gaps = starts.slice(1).map((at, index) => {
    return (Date.parse(`${at}Z`) - Date.parse(`${starts[index]}Z`)) / 60_000;
  });
  expect(Math.min(...gaps)).toBe(15);
});

it("finds a time that clocks move past midnight, also when that day has begun", () => {
  // On Saturday 27 March 2027 the clocks in Nuuk go from 23:00 to midnight, so 23:30 becomes 00:30.
  const all = [start({ week: ["saturday"] }, { at: ["23:30"] }, "America/Nuuk")];
  expect(nextTime(all, new Date("2027-03-28T00:10Z"))?.toISOString()).toBe(
    "2027-03-28T01:30:00.000Z",
  );
  expect(nextTime(all, new Date("2027-03-28T01:10Z"))?.toISOString()).toBe(
    "2027-03-28T01:30:00.000Z",
  );
});

it("knows days of the month and the last one", () => {
  const at = { at: ["10:00"] };
  // The next one after that is more than 62 days away.
  expect(nextTime([start({ month: [31] }, at)], new Date("2027-03-31T07:00Z"))).toEqual(
    new Date("2027-03-31T08:00Z"),
  );
  expect(between([start({ month: [31] }, at)], "2027-01-31T12:00Z", "2027-08-01T00:00Z")).toEqual([
    "2027-03-31T08:00",
    "2027-05-31T08:00",
    "2027-07-31T08:00",
  ]);
  expect(
    between([start({ month: [1, "last"] }, at)], "2028-01-31T12:00Z", "2028-04-30T12:00Z"),
  ).toEqual([
    "2028-02-01T09:00",
    "2028-02-29T09:00",
    "2028-03-01T09:00",
    "2028-03-31T08:00",
    "2028-04-01T08:00",
    "2028-04-30T08:00",
  ]);
});

it("takes the first of several times, and one that two of them share once", () => {
  const all = [
    start({ week: ["friday"] }, { at: ["16:00", "09:00"] }),
    start({ month: [1] }, { at: ["09:00"] }),
    start({ week: ["monday"] }, { every: 90, from: "08:00", to: "11:00" }, "Europe/London"),
  ];
  // 1 October is a Friday.
  expect(between(all, "2027-09-30T12:00Z", "2027-10-05T00:00Z")).toEqual([
    "2027-10-01T07:00",
    "2027-10-01T14:00",
    "2027-10-04T07:00",
    "2027-10-04T08:30",
    "2027-10-04T10:00",
  ]);
});

it.each([
  [[start(weekdays, { at: ["08:30"] })], "Weekdays at 08:30"],
  [[start({ week: ["friday"] }, { at: ["16:00"] })], "Fridays at 16:00"],
  [
    [start({ week: ["sunday", "monday", "friday"] }, { at: ["16:00", "08:30"] })],
    "Mondays, Fridays, and Sundays at 08:30 and 16:00",
  ],
  [[start({ week: ["sunday", "saturday"] }, { at: ["10:00"] })], "Weekends at 10:00"],
  [[start(everyDay, { at: ["07:00"] })], "Every day at 07:00"],
  [[start(everyDay, { every: 60, from: "08:00", to: "18:00" })], "Every hour, 08:00 to 18:00"],
  [
    [start(weekdays, { every: 120, from: "08:00", to: "18:00" })],
    "Weekdays every 2 hours, 08:00 to 18:00",
  ],
  [
    [start(everyDay, { every: 45, from: "08:00", to: "18:00" })],
    "Every 45 minutes, 08:00 to 18:00",
  ],
  [
    [start({ month: ["last", 22, 1, 13] }, { at: ["09:00"] })],
    "On the 1st, the 13th, the 22nd, and the last day of each month at 09:00",
  ],
  [
    [start(weekdays, { at: ["08:30"] }), start({ week: ["saturday"] }, { at: ["10:00"] })],
    "Weekdays at 08:30 · Saturdays at 10:00",
  ],
])("reads %j back", (all, sentence) => {
  expect(whensInWords(all)).toBe(sentence);
});

const once = (day: string, timeZone = "Europe/Vienna"): When => ({ on: "once", at: day, timeZone });
describe("a start that comes only once", () => {
  it.each([
    ["in winter", once("2027-01-07T09:00"), "2027-01-07T08:00Z"],
    ["in summer", once("2027-07-07T09:00"), "2027-07-07T07:00Z"],
    ["elsewhere", once("2027-01-07T09:00", "America/New_York"), "2027-01-07T14:00Z"],
    ["when clocks skip it", once("2027-03-28T02:30"), "2027-03-28T01:30Z"],
    ["when clocks show it twice", once("2027-10-31T02:30"), "2027-10-31T00:30Z"],
  ])("comes at what clocks show %s, and then never again", (_, start, at) => {
    const due = new Date(at);
    expect(nextTime([start], new Date("2027-01-01T00:00Z"))).toEqual(due);
    expect(nextTime([start], new Date(due.getTime() - 1))).toEqual(due);
    expect(nextTime([start], due)).toBeNull();
    expect(timeAfter([start], due, due)).toBeNull();
  });

  it("leaves the other times of its routine", () => {
    // 7 January 2027 is a Thursday.
    const all = [once("2027-01-07T09:00"), start({ week: ["friday"] }, { at: ["16:00"] })];
    expect(between(all, "2027-01-06T12:00Z", "2027-01-16T00:00Z")).toEqual([
      "2027-01-07T08:00",
      "2027-01-08T15:00",
      "2027-01-15T15:00",
    ]);
  });

  it("is not a day that no calendar has, or a time in another form", () => {
    const { when } = routineSettings.shape;
    expect(when.safeParse([once("2028-02-29T09:00")]).success).toBe(true);
    const wrong = ["2027-02-29T09:00", "2027-01-07T24:00", "2027-01-07", "2027-01-07T09:00Z"];
    expect(wrong.filter((day) => when.safeParse([once(day)]).success)).toEqual([]);
  });

  it("reads as a day and a time", () => {
    expect(whensInWords([once("2027-01-07T09:00")])).toBe("Once, on Thu 7 Jan at 09:00");
  });
});

it("says how many runs are left", () => {
  expect([1, 3].map(runsInWords)).toEqual(["One run left", "3 runs left"]);
});

it("names a time zone by its city", () => {
  expect(["Europe/Vienna", "America/New_York", "UTC"].map(zoneInWords)).toEqual([
    "Vienna time",
    "New York time",
    "UTC time",
  ]);
});

const nine = start(weekdays, { at: ["09:00"] });
it.each([
  ["one time", [nine], true],
  ["the same time twice", [nine, start({ month: [1] }, { at: ["09:00"] })], true],
  ["ten minutes apart", [start(weekdays, { at: ["09:00", "09:10"] })], false],
  [
    "ten minutes apart, in any order",
    [start(weekdays, { at: ["09:10", "12:00", "09:00"] })],
    false,
  ],
  ["15 minutes apart", [start(weekdays, { at: ["09:15", "09:00"] })], true],
  ["ten minutes apart in two of them", [nine, start({ month: [1] }, { at: ["09:10"] })], true],
  ["ten minutes apart on other days", [nine, start({ week: ["sunday"] }, { at: ["09:10"] })], true],
  ["every ten minutes", [start(weekdays, { every: 10, from: "09:00", to: "10:00" })], false],
  [
    "an end before its beginning",
    [start(weekdays, { every: 60, from: "18:00", to: "08:00" })],
    false,
  ],
  ["no time", [], false],
  [
    "nine of them",
    Array.from({ length: 9 }, (_, hour) => start(weekdays, { at: [`1${hour}:00`] })),
    false,
  ],
  ["a time zone that does not exist", [start(weekdays, { at: ["09:00"] }, "Vienna")], false],
  ["a time that no clock shows", [start(weekdays, { at: ["24:00"] })], false],
  ["no day", [start({ week: [] }, { at: ["09:00"] })], false],
])("can start at %s: %j", (_, all, isGood) => {
  expect(routineSettings.shape.when.safeParse(all).success).toBe(isGood);
});

const at = (days: StartDays, hour: string, timeZone?: string) =>
  start(days, { at: [hour] }, timeZone);
describe("a start less than 15 minutes after the last one is left out", () => {
  it.each([
    [
      "over midnight",
      [at({ week: ["monday"] }, "23:59"), at({ week: ["tuesday"] }, "00:00")],
      "2027-01-04T22:59Z",
      "2027-01-11T22:59Z",
    ],
    [
      // Vienna is one hour ahead.
      "in two time zones",
      [at(everyDay, "12:00", "UTC"), at(everyDay, "13:14")],
      "2027-01-04T12:00Z",
      "2027-01-05T12:00Z",
    ],
    [
      // On that day 02:30 becomes 03:30.
      "when clocks skip an hour",
      [at(everyDay, "02:30"), at(everyDay, "03:31")],
      "2027-03-28T01:30Z",
      "2027-03-29T00:30Z",
    ],
    [
      "but not after exactly 15 minutes",
      [at(everyDay, "12:00", "UTC"), at(everyDay, "13:15")],
      "2027-01-04T12:00Z",
      "2027-01-04T12:15Z",
    ],
  ])("%s", (_, all, last, next) => {
    const due = new Date(last);
    // A worker looks some seconds later.
    expect(timeAfter(all, due, new Date(due.getTime() + 7000))).toEqual(new Date(next));
  });

  it("and so is every time that passed while no worker looked", () => {
    const all = [start(everyDay, { every: 60, from: "08:00", to: "18:00" }, "UTC")];
    expect(timeAfter(all, new Date("2027-01-04T08:00Z"), new Date("2027-01-04T11:20Z"))).toEqual(
      new Date("2027-01-04T12:00Z"),
    );
  });
});

describe("the last time that came while no worker looked", () => {
  const hourly = [start(everyDay, { every: 60, from: "00:00", to: "23:00" }, "UTC")];
  const daily = [start(everyDay, { at: ["08:00"] }, "UTC")];
  const within = 12 * 60 * 60_000;
  const last = (all: Array<When>, first: string, now: string) =>
    lastCome(all, new Date(first), { now: new Date(now), within })
      ?.toISOString()
      .slice(0, 16);

  it("is the last of several", () => {
    expect(last(hourly, "2027-01-04T08:00Z", "2027-01-04T10:59Z")).toBe("2027-01-04T10:00");
    expect(last(hourly, "2027-01-04T08:00Z", "2027-01-04T08:00Z")).toBe("2027-01-04T08:00");
  });

  it("is one that still helps, also when the first one no longer does", () => {
    expect(last(hourly, "2027-01-01T08:00Z", "2027-01-04T10:59Z")).toBe("2027-01-04T10:00");
    expect(last(daily, "2027-01-01T08:00Z", "2027-01-04T10:59Z")).toBe("2027-01-04T08:00");
  });

  it("is the only one of a start that comes once, until that is too long ago", () => {
    const once: Array<When> = [{ on: "once", at: "2027-01-04T08:00", timeZone: "UTC" }];
    expect(last(once, "2027-01-04T08:00Z", "2027-01-04T19:59Z")).toBe("2027-01-04T08:00");
    expect(last(once, "2027-01-04T08:00Z", "2027-01-04T20:01Z")).toBeUndefined();
  });

  it("is none when all of them are too long ago", () => {
    expect(last(daily, "2027-01-04T08:00Z", "2027-01-04T20:01Z")).toBeUndefined();
    expect(last(daily, "2027-01-04T08:00Z", "2027-01-04T19:59Z")).toBe("2027-01-04T08:00");
  });
});

it("puts a start that comes once into words also before it has its day and time", () => {
  const starts = ["T", "T09:00", "2027-01-07T"].map((at) => once(at));
  expect(starts.map((start) => whensInWords([start]))).toEqual([
    "Once",
    "Once, at 09:00",
    "Once, on Thu 7 Jan",
  ]);
});

import { describe, expect, it } from "vite-plus/test";
import { routineSettings } from "./routine-contracts.ts";
import { closeStarts, nextTime, whensInWords, zoneInWords } from "./routine-time.ts";
import type { StartDays, Times, When } from "./when-contracts.ts";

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
  while (next <= new Date(to)) {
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
  // It works out 288 times, which a busy computer needs a while for.
])("in %s, every 15 minutes from %s to %s", { timeout: 20_000 }, (timeZone, from, to, count) => {
  const justBefore = new Date(Date.parse(from) - 1).toISOString();
  const starts = between(
    [start(everyDay, { every: 15, from: "00:00", to: "23:59" }, timeZone)],
    justBefore,
    to,
  );
  expect(starts).toHaveLength(count);
  const gaps = starts.slice(1).map((at, index) => {
    return (Date.parse(`${at}Z`) - Date.parse(`${starts[index]}Z`)) / 60_000;
  });
  expect(Math.min(...gaps)).toBe(15);
});

it("finds a time that clocks move past midnight, also when that day has begun", () => {
  // On Saturday 27 March 2027 the clocks in Nuuk go from 23:00 to midnight, so 23:30 becomes 00:30.
  const all = [start({ week: ["saturday"] }, { at: ["23:30"] }, "America/Nuuk")];
  expect(nextTime(all, new Date("2027-03-28T00:10Z")).toISOString()).toBe(
    "2027-03-28T01:30:00.000Z",
  );
  expect(nextTime(all, new Date("2027-03-28T01:10Z")).toISOString()).toBe(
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
  ["ten minutes apart in two of them", [nine, start({ month: [1] }, { at: ["09:10"] })], false],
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
const monday: StartDays = { week: ["monday"] };
const tuesday: StartDays = { week: ["tuesday"] };
const now = new Date("2026-12-30T12:00Z");
const TOO_CLOSE = "Leave at least 15 minutes between two starts.";

describe("two starts are too close", () => {
  it.each([
    [
      "over midnight",
      [at(monday, "23:59"), at(tuesday, "00:00")],
      "“Mondays at 23:59” and “Tuesdays at 00:00” are only 1 minute apart on January 5, 2027.",
    ],
    [
      "over midnight at the end of a month",
      [at({ month: ["last"] }, "23:50"), at({ month: [1] }, "00:04")],
      "“On the last day of each month at 23:50” and “On the 1st of each month at 00:04” are only 14 minutes apart on January 1, 2027.",
    ],
    [
      // Vienna is one hour ahead.
      "in two time zones",
      [at(everyDay, "12:00", "UTC"), at(everyDay, "13:01")],
      "“Every day at 12:00, UTC time” and “Every day at 13:01, Vienna time” are only 1 minute apart on December 30, 2026.",
    ],
    [
      // 14 hours ahead of UTC and 11 behind it, where it is still Saturday.
      "on two dates that are the same moment",
      [
        at({ week: ["monday"] }, "00:30", "Pacific/Kiritimati"),
        at({ week: ["saturday"] }, "23:35", "Pacific/Pago_Pago"),
      ],
      "“Mondays at 00:30, Kiritimati time” and “Saturdays at 23:35, Pago Pago time” are only 5 minutes apart on January 2, 2027.",
    ],
    [
      // New York changes its clocks on 14 March and Vienna on 28 March. In between they are 5 hours apart.
      "only while two zones have changed their clocks on different days",
      [at(everyDay, "14:00"), at(everyDay, "09:05", "America/New_York")],
      "“Every day at 14:00, Vienna time” and “Every day at 09:05, New York time” are only 5 minutes apart on March 14, 2027.",
    ],
    [
      "when clocks skip an hour",
      [at(everyDay, "02:30"), at(everyDay, "03:31")],
      "“Every day at 02:30” and “Every day at 03:31” are only 1 minute apart on March 28, 2027. Clocks skip 02:30 there on that day.",
    ],
    [
      // The next 29 March that is the last Sunday of its month.
      "when clocks skip an hour on a date that is years away",
      [at({ month: [29] }, "02:30"), at({ month: [29] }, "03:31")],
      "“On the 29th of each month at 02:30” and “On the 29th of each month at 03:31” are only 1 minute apart on March 29, 2037. Clocks skip 02:30 there on that day.",
    ],
    [
      // 1 February 2027 is a Monday.
      "on a day of the month that is a day of the week",
      [at({ month: [1] }, "09:00"), at(monday, "09:14")],
      "“On the 1st of each month at 09:00” and “Mondays at 09:14” are only 14 minutes apart on February 1, 2027.",
    ],
    [
      "of the same rhythm, when clocks skip an hour",
      [start(everyDay, { every: 25, from: "00:00", to: "23:59" })],
      "“Every day at 03:20” and “Every day at 02:30” are only 10 minutes apart on March 28, 2027. Clocks skip 02:30 there on that day.",
    ],
  ])("%s", (_, all, sentence) => {
    expect(closeStarts(all, now)).toBe(`${TOO_CLOSE} ${sentence}`);
  });

  it("says so in the settings of a routine", () => {
    const { error } = routineSettings.shape.when.safeParse([
      at(monday, "23:59"),
      at(tuesday, "00:00"),
    ]);
    expect(error?.issues.map(({ message }) => message)).toEqual([
      expect.stringMatching(/“Mondays at 23:59” and “Tuesdays at 00:00” are only 1 minute apart/u),
    ]);
  });
});

it.each([
  ["on days that never meet", [at({ month: [1] }, "09:00"), at({ month: [15] }, "09:05")]],
  ["on other days of the week", [at(monday, "09:00"), at(tuesday, "09:05")]],
  ["15 minutes apart over midnight", [at(monday, "23:50"), at(tuesday, "00:05")]],
  ["15 minutes apart in two zones", [at(everyDay, "12:00", "UTC"), at(everyDay, "13:15")]],
  ["at one moment in two zones", [at(everyDay, "12:00", "Europe/Paris"), at(everyDay, "12:00")]],
  // 02:30 becomes 03:30.
  ["at one moment once clocks have skipped one", [at(everyDay, "02:30"), at(everyDay, "03:30")]],
  ["every 15 minutes", [start(everyDay, { every: 15, from: "00:00", to: "23:59" })]],
  ["every 45 minutes", [start(everyDay, { every: 45, from: "00:00", to: "23:59" })]],
])("two starts can be %s", (_, all) => {
  expect(closeStarts(all, now)).toBeNull();
});

it("agrees with the real next times all around the changes of the clocks", () => {
  // Every 20 minutes of an evening in New York, against one time in Vienna that is skipped once.
  const starts = Array.from({ length: 12 }, (_, index) => {
    const hour = new Date((19 * 60 + index * 20) * 60_000).toISOString().slice(11, 16);
    return { hour, all: [at(everyDay, "02:30"), at(everyDay, hour, "America/New_York")] };
  });
  const near = starts.filter(({ all }) => {
    const times = [
      ...between(all, "2027-03-12T00:00Z", "2027-03-30T00:00Z"),
      ...between(all, "2027-10-29T00:00Z", "2027-11-09T00:00Z"),
    ].map((time) => Date.parse(`${time}Z`));
    return times.some((time, index) => time - (times[index - 1] ?? 0) < 15 * 60_000);
  });
  // Six hours behind, five for some weeks, and six again on the day when 02:30 is skipped.
  expect(near.map(({ hour }) => hour)).toEqual(["20:20", "20:40", "21:20", "21:40"]);
  const said = starts.filter(({ all }) => closeStarts(all, now) !== null);
  expect(said.map(({ hour }) => hour)).toEqual(near.map(({ hour }) => hour));
});

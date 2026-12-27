import { expect, it } from "vite-plus/test";
import { blockersOf, instantOf } from "./thread.ts";

it.each([
  ["Europe/Vienna", "2027-01-04T09:00", "2027-01-04T08:00"],
  ["Europe/Vienna", "2027-07-05T09:00", "2027-07-05T07:00"],
  // Summer time begins at 2:00 on 28 March, and the clocks skip an hour.
  ["Europe/Vienna", "2027-03-28T01:59", "2027-03-28T00:59"],
  ["Europe/Vienna", "2027-03-28T02:30", "2027-03-28T01:30"],
  ["Europe/Vienna", "2027-03-28T03:00", "2027-03-28T01:00"],
  ["Europe/Vienna", "2027-03-29T09:00", "2027-03-29T07:00"],
  // It ends at 3:00 on 31 October, and the clocks show 2:30 twice. The first one counts.
  ["Europe/Vienna", "2027-10-31T01:30", "2027-10-30T23:30"],
  ["Europe/Vienna", "2027-10-31T02:30", "2027-10-31T00:30"],
  ["Europe/Vienna", "2027-10-31T03:30", "2027-10-31T02:30"],
  // Greenland changes in the evening of the day before.
  ["America/Nuuk", "2027-03-27T21:59", "2027-03-27T23:59"],
  ["America/Nuuk", "2027-03-28T09:00", "2027-03-28T10:00"],
  ["America/New_York", "2027-03-14T03:00", "2027-03-14T07:00"],
  ["Asia/Kolkata", "2027-01-04T09:00", "2027-01-04T03:30"],
  ["Pacific/Kiritimati", "2027-01-01T00:00", "2026-12-31T10:00"],
])("in %s, the clocks show %s at %s UTC", (timeZone, local, instant) => {
  expect(instantOf(local, timeZone)?.toISOString()).toBe(instant + ":00.000Z");
});

it.each([
  "",
  "tomorrow",
  "2027-01-04",
  "2027-01-04T09:00Z",
  "2027-01-04T09:00+01:00",
  "2027-02-31T09:00",
  "2027-01-04T25:00",
])("%j is no time that clocks show", (local) => {
  expect(instantOf(local, "Europe/Vienna")).toBeNull();
});

it.each([
  ["queued", false, ["helpdesk"]],
  ["running", false, ["helpdesk"]],
  ["running", true, []],
  ["paused", false, []],
  ["complete", false, []],
  ["stopped", false, []],
] as const)("work that is %s, its own: %s, is held up by %j", (status, isOwn, blockers) => {
  const thread = { run: { id: "run", status }, agentId: "helpdesk", tasks: [] };
  expect(blockersOf(thread, isOwn ? "run" : null)).toEqual(blockers);
});

it("is held up once by each agent that has a task whose result is not back, also for itself", () => {
  const run = { id: "run", status: "running" as const };
  const tasks = [
    { agentId: "finance", state: "working" },
    { agentId: "finance", state: "complete" },
    { agentId: "legal", state: "waiting" },
  ];
  expect(blockersOf({ run, agentId: "helpdesk", tasks }, "run")).toEqual(["finance"]);
  expect(blockersOf({ run, agentId: "helpdesk", tasks }, null)).toEqual(["helpdesk", "finance"]);
});

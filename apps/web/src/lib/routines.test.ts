import type { RoutineSummary } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { canRun, isDue } from "./routines.ts";

const now = new Date("2027-01-07T08:00:00Z");
const id = "aaaaaaaa-6f0c-4d0e-9d3b-0a4a3c1f7e11";
const once = (at: string): RoutineSummary["when"] => [{ on: "once", at, timeZone: "UTC" }];
const fridays: RoutineSummary["when"] = [
  { on: "time", days: { week: ["friday"] }, times: { at: ["16:00"] }, timeZone: "UTC" },
];

it("offers to resume only a routine that has a run and a time left", () => {
  const finished = { state: "finished" as const, runsLeft: null };
  expect(canRun({ ...finished, when: once("2027-01-07T07:00") }, now)).toBe(false);
  expect(canRun({ ...finished, when: once("2027-01-07T09:00") }, now)).toBe(true);
  expect(canRun({ ...finished, when: fridays }, now)).toBe(true);
  expect(canRun({ ...finished, when: fridays, runsLeft: 0 }, now)).toBe(false);
  // Its time has just come, and the run begins in a moment.
  expect(canRun({ state: "on", runsLeft: null, when: once("2027-01-07T08:00") }, now)).toBe(true);
});

it("knows that a time has come which waits for other work in the thread", () => {
  const routine = { id, name: "Look again" };
  const [soon, past] = ["2027-01-07T08:00:01.000Z", "2027-01-07T08:00:00.000Z"];
  expect(isDue({ ...routine, nextAt: soon }, now.getTime())).toBe(false);
  expect(isDue({ ...routine, nextAt: past }, now.getTime())).toBe(true);
});

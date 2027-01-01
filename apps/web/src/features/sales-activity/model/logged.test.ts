import { expect, it } from "vite-plus/test";
import { checkDay } from "./logged.ts";

it.each([
  ["2027-01-05", null],
  ["2020-02-29", null],
  ["", "Enter the day on which it took place."],
  ["2027-01-06", "This day is still to come. Log it once it took place."],
])("a call on %j", (day, problem) => {
  expect(checkDay({ day, contacts: [] }, "2027-01-05")).toBe(problem);
});

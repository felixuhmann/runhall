import { describe, expect, it } from "vite-plus/test";
import { matching, startedIn, typedAt } from "./typing.ts";

const skills = ["weekly-report", "report", "invoice"].map((name) => ({
  id: name + "-id",
  name,
  description: name === "invoice" ? "Checks a weekly invoice" : "Writes it",
}));

describe("typing a skill", () => {
  it("knows the name at the caret, and only after a slash that begins a word", () => {
    expect(typedAt("/", 1)).toEqual({ start: 0, query: "" });
    expect(typedAt("/Week", 5)).toEqual({ start: 0, query: "week" });
    expect(typedAt("Please /weekly for June", 14)).toEqual({ start: 7, query: "weekly" });
    expect(typedAt("Please /weekly for June", 18)).toBeNull();
    expect(typedAt("and/or", 6)).toBeNull();
    expect(typedAt("/tmp/file", 9)).toBeNull();
  });

  it("offers names that begin with it first", () => {
    expect(matching(skills, "report").map(({ name }) => name)).toEqual(["report", "weekly-report"]);
    expect(matching(skills, "week").map(({ name }) => name)).toEqual(["weekly-report", "invoice"]);
    expect(matching(skills, "none")).toEqual([]);
  });
});

const started = (text: string, picked = new Map<string, string>()) =>
  startedIn(text, skills, picked);

it("starts the skills a message names, each once", () => {
  expect(started("/weekly-report for June")).toEqual(["weekly-report-id"]);
  expect(started("First /report, then\n/invoice and /report.")).toEqual([
    "report-id",
    "invoice-id",
  ]);
  expect(started("/reports and/report /report/x /unknown")).toEqual([]);
  // Also one that is gone by now, so that the server can say so.
  const picked = new Map([["report", "other-id"]]);
  expect(started("/report and /invoice", picked)).toEqual(["other-id", "invoice-id"]);
  expect(started("/invoice", picked)).toEqual(["invoice-id"]);
});

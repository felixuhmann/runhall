import { describe, expect, it } from "vite-plus/test";
import { Refusal } from "@/lib/api/refusal";
import { describeAudience, describeOwners, explainRename, explainSnooze } from "./wording.ts";

const elsewhere = new Refusal("changed_elsewhere");

const thread = (shared: boolean, ...owners: Array<string>) => ({
  shared,
  starter: "Jay",
  owners: owners.map((name) => ({ userId: name.toLowerCase(), name })),
});

describe("a form that met a change of someone else", () => {
  it("says what the thread is called now", () => {
    expect(explainRename(elsewhere, "Budget")).toBe(
      "Someone called it “Budget” since. Save again to use your name instead.",
    );
    expect(explainRename(elsewhere, null)).toBe(
      "Someone took its name away since. Save again to use yours.",
    );
  });

  it("offers to snooze it all the same", () => {
    expect(explainSnooze(elsewhere)).toBe(
      "Something happened in this thread since. Snooze it again to do so anyway.",
    );
  });

  it("says anything else like a menu does", () => {
    const refused = new Refusal("still_working", { agents: ["Finance"] });
    const why = "Finance still works in this thread. Settle it when that is done.";
    expect([explainRename(refused, null), explainSnooze(refused)]).toEqual([why, why]);
  });
});

describe("who a thread belongs to", () => {
  it("names the reader first", () => {
    expect(describeOwners(thread(true, "Jay", "Mira"), "mira")).toBe("Owned by you and Jay");
    expect(describeOwners(thread(true, "Jay"), "mira")).toBe("Owned by Jay");
  });

  it("says who sees it", () => {
    expect(describeAudience(thread(true, "Jay"), "mira")).toBe(
      "Shared, started by Jay · Owned by Jay",
    );
    expect(describeAudience(thread(false, "Mira"), "mira")).toBe("Only me");
  });
});

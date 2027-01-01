import type { ChangeProjectInput, ProjectActivity } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { Refusal } from "@/lib/api/refusal";
import {
  describeProjectActivity,
  describeProjectRefusal,
  describeUpdateRefusal,
} from "./wording.ts";

const by = (name: string) => ({
  by: { name, face: null },
  at: "2027-01-05T09:00:00.000Z",
  thread: null,
});
const ana = { userId: "ana", name: "Ana" };
const sam = { userId: "sam", name: "Sam" };
const manualAt = (url: string) =>
  ({ property: "link", to: { kind: "web", url, title: "Manual" } }) as const;

const words = (line: ProjectActivity) => describeProjectActivity(line, "objective");

describe("what happened to a project", () => {
  it.each<[ProjectActivity, string]>([
    [{ ...by("Ana"), kind: "created" }, "Ana created this project"],
    [{ ...by("Ana"), kind: "name", from: "App", to: "Web" }, "Ana renamed it from “App” to “Web”"],
    [{ ...by("Ana"), kind: "summary", from: null, to: "Go" }, "Ana wrote the summary"],
    [{ ...by("Ana"), kind: "summary", from: "Go", to: "Stay" }, "Ana changed the summary"],
    [{ ...by("Ana"), kind: "summary", from: "Go", to: null }, "Ana removed the summary"],
    [
      { ...by("Ana"), kind: "status", from: "backlog", to: "in_progress" },
      "Ana moved it from Backlog to In progress",
    ],
    [{ ...by("Ana"), kind: "lead", from: null, to: sam }, "Ana made Sam the lead"],
    [{ ...by("Ana"), kind: "lead", from: sam, to: ana }, "Ana changed the lead from Sam to Ana"],
    [{ ...by("Ana"), kind: "lead", from: sam, to: null }, "Ana removed the lead Sam"],
    [
      { ...by("Kim"), kind: "lead_left", who: sam },
      "Sam left the workspace, so this project has no lead",
    ],
    [
      { ...by("Ana"), kind: "start", from: null, to: "2020-03-19" },
      "Ana set the start day to 19 Mar 2020",
    ],
    [
      { ...by("Ana"), kind: "target", from: "2020-03-19", to: "2021-04-02" },
      "Ana changed the target day from 19 Mar 2020 to 2 Apr 2021",
    ],
    [
      { ...by("Ana"), kind: "target", from: "2020-03-19", to: null },
      "Ana removed the target day of 19 Mar 2020",
    ],
    [
      { ...by("Ana"), kind: "customer", from: null, to: { id: "n", name: "Northstar" } },
      "Ana set the customer to Northstar",
    ],
    [
      {
        ...by("Ana"),
        kind: "customer",
        from: { id: "n", name: "Northstar" },
        to: { id: "h", name: "Halden Studio" },
      },
      "Ana changed the customer from Northstar to Halden Studio",
    ],
    [
      { ...by("Ana"), kind: "customer", from: { id: "n", name: "Northstar" }, to: null },
      "Ana removed the customer Northstar",
    ],
    [{ ...by("Ana"), kind: "trashed" }, "Ana moved it to Trash"],
    [{ ...by("Ana"), kind: "restored" }, "Ana restored it from Trash"],
  ])("%# reads as a sentence", (line, text) => {
    expect(describeProjectActivity(line, "project")).toBe(text);
  });

  it("calls an objective what it is", () => {
    expect(words({ ...by("Ana"), kind: "created" })).toBe("Ana created this objective");
    expect(words({ ...by("Ana"), kind: "lead", from: null, to: sam })).toBe(
      "Ana made Sam the owner",
    );
    expect(words({ ...by("Ana"), kind: "status", from: "planned", to: "in_progress" })).toBe(
      "Ana moved it from Planned to Active",
    );
    expect(words({ ...by("Kim"), kind: "lead_left", who: sam })).toBe(
      "Sam left the workspace, so this objective has no owner",
    );
  });
});

describe("a change of a project that was refused", () => {
  const activity: Array<ProjectActivity> = [
    { ...by("Ana"), kind: "status", from: "backlog", to: "planned" },
    { ...by("Sam"), kind: "status", from: "planned", to: "completed" },
    { ...by("Kim"), kind: "lead_left", who: sam },
  ];
  const why = (code: string, input: ChangeProjectInput) =>
    describeProjectRefusal(new Refusal(code), input, {
      kind: "project",
      activity,
      links: [{ id: "one", kind: "web", url: "https://example.com/doc", title: "User guide" }],
    });
  const lead = { property: "lead", from: "sam", to: "ana" } as const;
  const link = { property: "link", to: { kind: "page", pageId: "plan" } } as const;

  it("says what someone else did instead", () => {
    expect(why("changed_elsewhere", { property: "status", from: "planned", to: "canceled" })).toBe(
      "Sam moved it from Planned to Completed. Your change was not saved.",
    );
    expect(why("changed_elsewhere", lead)).toBe(
      "Sam left the workspace, so this project has no lead. Your change was not saved.",
    );
    expect(
      why("changed_elsewhere", { property: "milestone", id: "beta", from: null, to: null }),
    ).toBe("This changed elsewhere. Your change was not saved.");
  });

  it("says that the company is gone that somebody chose as customer", () => {
    expect(why("invalid", { property: "customer", from: null, to: "northstar" })).toBe(
      "This company is no longer there. Your change was not saved.",
    );
  });

  it("says that a project is gone that an objective should get", () => {
    const input = { property: "project", projectId: "app", isServed: true } as const;
    expect(
      describeProjectRefusal(new Refusal("invalid"), input, { kind: "objective", activity }),
    ).toBe("This project is no longer there. Your change was not saved.");
    expect(
      describeProjectRefusal(new Refusal("not_found"), input, { kind: "objective", activity }),
    ).toBe("Someone moved this objective to Trash.");
  });

  it("names the link that is there already", () => {
    expect(why("changed_elsewhere", manualAt("https://example.com/doc"))).toBe(
      "This address is already linked as “User guide”.",
    );
    // Someone removed it again by then.
    expect(why("changed_elsewhere", manualAt("https://example.com/other"))).toBe(
      "This changed elsewhere. The link was not added.",
    );
  });

  it("says what is gone", () => {
    expect(why("not_found", lead)).toBe("Someone moved this project to Trash.");
    expect(why("invalid", lead)).toBe(
      "This person is no longer in the workspace. Your change was not saved.",
    );
    expect(why("invalid", link)).toBe("This page is no longer there. The link was not added.");
  });
});

describe("why an update was not posted", () => {
  it("says so when the project is in Trash", () => {
    expect(describeUpdateRefusal(new Refusal("not_found"), "objective")).toBe(
      "Someone moved this objective to Trash. Your update was not posted.",
    );
  });

  it("asks to post again when no answer came", () => {
    expect(describeUpdateRefusal(new TypeError("Failed to fetch"), "project")).toContain(
      "Post again with the same words",
    );
  });
});

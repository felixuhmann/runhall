import type {
  ChangeProjectInput,
  ProjectActivity,
  ProjectStatus,
  WorkHealth,
} from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { Refusal } from "@/lib/api/refusal";
import { countOf, countProjects, milestoneStatus, percentOf, projectsIn } from "./progress.ts";
import { describeProjectActivity, describeProjectRefusal } from "./wording.ts";

const by = (name: string) => ({
  by: { name, face: null },
  at: "2027-01-05T09:00:00.000Z",
  thread: null,
});
const ana = { userId: "ana", name: "Ana" };
const sam = { userId: "sam", name: "Sam" };
const manualAt = (url: string) =>
  ({ property: "link", to: { kind: "web", url, title: "Manual" } }) as const;

describe("progress", () => {
  it("is 100 only when nothing is left", () => {
    expect(percentOf({ done: 0, of: 0 })).toBe(0);
    expect(percentOf({ done: 14, of: 24 })).toBe(58);
    expect(percentOf({ done: 199, of: 200 })).toBe(99);
    expect(percentOf({ done: 200, of: 200 })).toBe(100);
    expect(countOf({ done: 1, of: 1 }, "milestone")).toBe("1 of 1 milestone");
    expect(countOf({ done: 0, of: 0 }, "issue")).toBe("0 of 0 issues");
  });

  it("says when an objective has nothing to count", () => {
    expect(countProjects({ done: 2, of: 2 })).toBe("2 of 2 projects");
    expect(countProjects({ done: 0, of: 0 })).toBe("No projects to count");
  });

  it("shows a milestone as begun once one of its issues is done", () => {
    const beta = { id: "beta", name: "Beta", dueOn: "2027-01-05", isDone: false };
    expect(milestoneStatus({ ...beta, progress: { done: 0, of: 2 } })).toBe("planned");
    expect(milestoneStatus({ ...beta, progress: { done: 1, of: 2 } })).toBe("in_progress");
    // Only canceled ones are left in it.
    expect(milestoneStatus({ ...beta, isDone: true, progress: { done: 0, of: 0 } })).toBe(
      "completed",
    );
  });
});

const project = (id: string, status: ProjectStatus, health: WorkHealth | null) => ({
  kind: "project" as const,
  id,
  name: id,
  summary: null,
  lead: id === "off" ? ana : null,
  status,
  startOn: null,
  targetOn: null,
  company: null,
  latest: health && { health, by: { name: "Ana", face: null }, at: "2027-01-05T09:00:00.000Z" },
  issueCount: 0,
  progress: { done: 0, of: 0 },
  milestones: { done: 0, of: 0 },
});

describe("the views of projects", () => {
  const all = [
    project("silent", "in_progress", null),
    project("on", "in_progress", "on_track"),
    project("risk", "backlog", "at_risk"),
    project("off", "planned", "off_track"),
    project("completed", "completed", "off_track"),
    project("canceled", "canceled", "at_risk"),
  ];

  it("has open projects at risk or off track under At risk", () => {
    expect(projectsIn("at-risk", all, "ana").map(({ id }) => id)).toEqual(["risk", "off"]);
    expect(projectsIn("mine", all, "ana").map(({ id }) => id)).toEqual(["off"]);
    expect(projectsIn("all", all, "ana")).toHaveLength(6);
  });
});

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

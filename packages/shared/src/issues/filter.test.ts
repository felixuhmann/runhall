import { describe, expect, it } from "vite-plus/test";
import { todayIn } from "../days.ts";
import { byId } from "../primitives.ts";
import type { ProjectChoice } from "../projects/project.ts";
import { arrange, dayIn, dueGroup, flat, namesIn, positionBetween } from "./arrange.ts";
import { clashOf, customerOf, givenCustomerOf } from "./customer.ts";
import {
  VIEW_FILTER,
  issueGroup,
  issueLayout,
  issueOrder,
  issueFilter,
  issueView,
  noFilter,
} from "./filter.ts";
import type { IssueArrangement, IssueFilter } from "./filter.ts";
import { followUpsIn, matches, matchesAll } from "./order.ts";
import type { Looker } from "./order.ts";
import { issuePriority, issueStatus } from "./status.ts";
import type { IssueSummary } from "./status.ts";

const [mira, zoe, bug, design, cleo, scout] = [
  "00000000-0000-4000-8000-000000000001",
  "00000000-0000-4000-8000-000000000002",
  "00000000-0000-4000-8000-00000000000a",
  "00000000-0000-4000-8000-00000000000b",
  "00000000-0000-4000-8000-0000000000c1",
  "00000000-0000-4000-8000-0000000000c2",
];
const [mobile, web, old] = [
  "00000000-0000-4000-8000-0000000000a1",
  "00000000-0000-4000-8000-0000000000a2",
  "00000000-0000-4000-8000-0000000000a3",
];
const [northstar, halden, unused] = [
  "00000000-0000-4000-8000-0000000000e1",
  "00000000-0000-4000-8000-0000000000e2",
  "00000000-0000-4000-8000-0000000000e3",
];
const choice = (
  id: string,
  name: string,
  status: ProjectChoice["status"],
  companyId: string | null = null,
): ProjectChoice => ({
  id,
  name,
  status,
  leadId: null,
  companyId,
  milestones: [],
});
const projects = [
  choice(mobile, "Mobile", "in_progress", northstar),
  choice(old, "Old", "completed", unused),
  choice("00000000-0000-4000-8000-0000000000a4", "Shut", "canceled"),
  choice(web, "Web", "backlog"),
];
const [portal, website] = [
  "00000000-0000-4000-8000-0000000000d1",
  "00000000-0000-4000-8000-0000000000d2",
];
const looker: Looker = {
  me: mira,
  today: "2027-01-06",
  projects: byId(projects),
  deals: byId([
    { id: portal, name: "Portal", companyId: northstar, state: "open" },
    { id: website, name: "Website", companyId: halden, state: "open" },
  ]),
};
const namesOf = (issues: Array<IssueSummary>) =>
  namesIn(
    issues,
    [
      { userId: mira, name: "mira" },
      { userId: zoe, name: "Zoe" },
    ],
    [
      { id: scout, name: "Scout", face: "🔭" },
      { id: cleo, name: "cleo", face: "🦊" },
    ],
    [
      { id: bug, name: "Bug" },
      { id: design, name: "Design" },
      ...projects,
      { id: northstar, name: "Northstar" },
      { id: halden, name: "Halden Studio" },
      { id: unused, name: "Zebra" },
    ],
  );
const issue = (number: number, rest: Partial<IssueSummary> = {}): IssueSummary => ({
  id: `id-${number}`,
  number,
  title: `Issue ${number}`,
  status: "todo",
  priority: "none",
  assignee: null,
  agentId: null,
  dueOn: null,
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
  parent: null,
  pointsTo: [],
  position: null,
  ...rest,
});
const arrangement = (rest: Partial<IssueArrangement> = {}): IssueArrangement => ({
  filters: [],
  group: "status",
  order: "newest",
  layout: "list",
  ...rest,
});
const shape = (issues: Array<IssueSummary>, rest: Partial<IssueArrangement> = {}) =>
  arrange(issues, arrangement(rest), looker, namesOf(issues)).map(
    (group) => [group.key, group.issues.map(({ number }) => number)] as const,
  );
const found = (issues: Array<IssueSummary>, filter: Partial<IssueFilter>, given = looker) =>
  issues.flatMap((each) => (matches(each, { ...noFilter, ...filter }, given) ? [each.number] : []));
const on = (...days: Array<string>) =>
  days.map((dueOn, index) => issue(days.length - index, { dueOn }));
const days = (issues: Array<IssueSummary>, today: string, due: IssueFilter["due"]) =>
  issues.flatMap((each) =>
    matches(each, { ...noFilter, due }, { ...looker, today }) ? [each.dueOn] : [],
  );
const order = (issues: Array<IssueSummary>, by: IssueArrangement["order"]) =>
  flat(arrange(issues, arrangement({ order: by }), looker, namesOf(issues))).map(
    ({ number }) => number,
  );

const numbersByDeal = (all: Array<IssueSummary>) =>
  [...followUpsIn(all)].map(([id, next]) => [id, next.map(({ number }) => number)]);
const dueColumns = (filter: Partial<IssueFilter>) =>
  shape([], { group: "due", layout: "board", filters: [{ ...noFilter, ...filter }] }).map(
    ([key]) => key,
  );
const clashAt = (dealId: string | null, projectId: string) =>
  clashOf({ dealId, ...within(projectId) }, looker);

describe("a filter", () => {
  const issues = [
    issue(5, { priority: "high", assignee: { userId: mira, name: "Mira" }, labelIds: [bug] }),
    issue(4, { priority: "high", assignee: { userId: zoe, name: "Zoe" } }),
    issue(3, { priority: "low", assignee: { userId: mira, name: "Mira" }, agentId: cleo }),
    issue(2, { priority: "urgent", agentId: scout, labelIds: [bug, design] }),
    issue(1, { status: "done" }),
  ];

  it("takes any value of a field, and needs every field", () => {
    expect(found(issues, {})).toEqual([5, 4, 3, 2, 1]);
    expect(found(issues, { priority: ["high", "urgent"] })).toEqual([5, 4, 2]);
    expect(found(issues, { priority: ["high", "urgent"], assignee: ["me"] })).toEqual([5]);
    expect(found(issues, { assignee: ["none", zoe] })).toEqual([4, 2, 1]);
    expect(found(issues, { label: [design] })).toEqual([2]);
    expect(found(issues, { agent: [cleo] })).toEqual([3]);
    expect(found(issues, { agent: ["none", scout] })).toEqual([5, 4, 2, 1]);
    expect(found(issues, { label: ["none"], status: ["todo"] })).toEqual([4, 3]);
  });

  it("finds nothing for me when nobody looks", () => {
    expect(found(issues, { assignee: ["me"] }, { ...looker, me: null })).toEqual([]);
  });

  it("is complete when it is stored, and keeps no word it does not know", () => {
    expect(issueFilter.safeParse({ status: ["todo"] }).success).toBe(false);
    expect(issueFilter.safeParse({ ...noFilter, status: ["waiting"] }).success).toBe(false);
    expect(issueFilter.parse({ ...noFilter, label: [bug.toUpperCase()] }).label).toEqual([bug]);
  });
});

describe("due", () => {
  it.each([
    ["a Monday", "2027-01-04"],
    ["a Wednesday", "2027-01-06"],
    ["a Sunday", "2027-01-10"],
  ])("this week goes from Monday to Sunday, also on %s", (_, today) => {
    const week = on("2027-01-03", "2027-01-04", "2027-01-10", "2027-01-11");
    expect(days(week, today, ["week"])).toEqual(["2027-01-04", "2027-01-10"]);
  });

  it.each(["2026-12-28", "2027-01-01", "2027-01-03"])(
    "this week goes over New Year on %s",
    (today) => {
      const week = on("2026-12-27", "2026-12-28", "2027-01-03", "2027-01-04");
      expect(days(week, today, ["week"])).toEqual(["2026-12-28", "2027-01-03"]);
    },
  );

  it("overdue is before today and still open", () => {
    const issues = [
      issue(4, { dueOn: "2027-01-06" }),
      issue(3, { dueOn: "2027-01-05" }),
      issue(2, { dueOn: "2027-01-05", status: "done" }),
      issue(1),
    ];
    expect(found(issues, { due: ["overdue"] })).toEqual([3]);
    expect(found(issues, { due: ["overdue", "none"] })).toEqual([3, 1]);
    expect(found(issues, { due: ["week"] })).toEqual([4, 3]);
  });

  it("goes by the day in the time zone of the workspace", () => {
    const now = new Date("2026-12-31T23:30:00Z");
    expect(todayIn("UTC", now)).toBe("2026-12-31");
    expect(todayIn("Europe/Vienna", now)).toBe("2027-01-01");
    expect(todayIn("America/Los_Angeles", now)).toBe("2026-12-31");
    // The night when clocks go forward.
    expect(todayIn("Europe/Vienna", new Date("2027-03-28T00:59:00Z"))).toBe("2027-03-28");
  });
});

describe("groups", () => {
  it("follow the status, from review in a list and from left to right on a board", () => {
    const issues = [
      issue(4, { status: "in_review" }),
      issue(3, { status: "done" }),
      issue(2),
      issue(1, { status: "in_progress" }),
    ];
    const filters = [VIEW_FILTER.active];
    expect(shape(issues, { filters })).toEqual([
      ["in_review", [4]],
      ["in_progress", [1]],
      ["todo", [2]],
    ]);
    expect(shape(issues.slice(0, 1), { filters, layout: "board" })).toEqual([
      ["todo", []],
      ["in_progress", []],
      ["in_review", [4]],
    ]);
    const both = [...filters, { ...noFilter, status: ["todo" as const, "done" as const] }];
    expect(shape(issues, { filters: both, layout: "board" })).toEqual([["todo", [2]]]);
  });

  it("follow the priority, with every column on a board", () => {
    const issues = [issue(3), issue(2, { priority: "low" }), issue(1, { priority: "urgent" })];
    expect(shape(issues, { group: "priority" })).toEqual([
      ["urgent", [1]],
      ["low", [2]],
      ["none", [3]],
    ]);
    expect(shape(issues, { group: "priority", layout: "board" }).map(([key]) => key)).toEqual([
      "urgent",
      "high",
      "medium",
      "low",
      "none",
    ]);
  });

  it("sort people, agents and labels by name and tell equal names apart, with none at the end", () => {
    const issues = [
      issue(6),
      issue(5, { assignee: { userId: zoe, name: "An old name" }, labelIds: [bug, design] }),
      issue(4, { assignee: { userId: "left too", name: "Nora" } }),
      issue(3, { assignee: { userId: "left", name: "Nora" }, labelIds: [design] }),
      issue(2, { assignee: { userId: mira, name: "Mira" } }),
    ];
    expect(shape(issues, { group: "assignee" })).toEqual([
      [mira, [2]],
      ["left", [3]],
      ["left too", [4]],
      [zoe, [5]],
      ["none", [6]],
    ]);
    const called = (group: IssueArrangement["group"]) =>
      arrange(issues, arrangement({ group }), looker, namesOf(issues)).map(({ name }) => name);
    const given = [issue(3), issue(2, { agentId: scout }), issue(1, { agentId: cleo })];
    expect(shape(given, { group: "agent" })).toEqual([
      [cleo, [1]],
      [scout, [2]],
      ["none", [3]],
    ]);
    expect(called("assignee")).toEqual(["mira", "Nora", "Nora", "Zoe", null]);
    expect(called("label")).toEqual(["Bug", "Design", null]);
    expect(called("status")).toEqual([null]);
    const byLabel = arrangement({ group: "label" });
    expect(shape(issues, { group: "label" })).toEqual([
      [bug, [5]],
      [design, [5, 3]],
      ["none", [6, 4, 2]],
    ]);
    expect(
      flat(arrange(issues, byLabel, looker, namesOf(issues))).map(({ number }) => number),
    ).toEqual([5, 3, 6, 4, 2]);
  });
});

const within = (projectId: string) => ({ assignment: { projectId, milestoneId: null } });

describe("projects", () => {
  const issues = [issue(4, within(old)), issue(3, within(web)), issue(2), issue(1, within(web))];

  it("filters by one of several, or by none", () => {
    expect(found(issues, { project: [web] })).toEqual([3, 1]);
    expect(found(issues, { project: [mobile, "none"] })).toEqual([2]);
  });

  it("groups by name, and a board also offers open projects without an issue", () => {
    const list = [
      [old, [4]],
      [web, [3, 1]],
      ["none", [2]],
    ];
    expect(shape(issues, { group: "project" })).toEqual(list);
    expect(shape(issues, { group: "project", layout: "board" })).toEqual([[mobile, []], ...list]);
    const filters = [{ ...noFilter, project: [web] }];
    expect(shape(issues, { group: "project", layout: "board", filters })).toEqual([[web, [3, 1]]]);
  });
});

describe("deals", () => {
  const issues = [
    issue(5, { dealId: portal, dueOn: "2027-01-14" }),
    issue(4, { dealId: portal, dueOn: "2027-01-07" }),
    issue(3, { dealId: website }),
    issue(2, { dealId: portal, dueOn: "2027-01-05", status: "done" }),
    issue(1),
  ];

  it("filters by one of several, by any, or by none", () => {
    expect(found(issues, { deal: ["any"] })).toEqual([5, 4, 3, 2]);
    expect(found(issues, { deal: [website, "none"] })).toEqual([3, 1]);
  });

  it("counts an issue of a closed deal as no follow-up, and still finds it by the deal", () => {
    const deals = byId([
      { id: portal, name: "Portal", companyId: northstar, state: "won" as const },
    ]);
    const numbers = (deal: IssueFilter["deal"]) =>
      issues.flatMap((it) =>
        matchesAll(it, [{ ...noFilter, deal }], { ...looker, deals }) ? it.number : [],
      );
    expect(numbers(["any"])).toEqual([]);
    expect(numbers([portal])).toEqual([5, 4, 2]);
  });

  it("knows the open follow-ups of each deal, the one that is due first at the beginning", () => {
    expect(numbersByDeal(issues)).toEqual([
      [portal, [4, 5]],
      [website, [3]],
    ]);
    const another = issue(6, { dealId: portal, dueOn: "2027-01-06" });
    expect(followUpsIn([another, ...issues]).get(portal)?.[0]).toBe(another);
  });
});

describe("groups by due day", () => {
  // A Wednesday.
  const today = looker.today;
  const issues = [
    issue(9, { dueOn: "2027-01-05", status: "done" }),
    issue(8, { dueOn: "2027-01-05" }),
    issue(7, { dueOn: "2027-01-06" }),
    issue(6, { dueOn: "2027-01-07" }),
    issue(5, { dueOn: "2027-01-08" }),
    issue(4, { dueOn: "2027-01-10" }),
    issue(3, { dueOn: "2027-01-11" }),
    issue(2),
  ];

  it("follow the days, with what is closed at the end", () => {
    expect(shape(issues, { group: "due" })).toEqual([
      ["overdue", [8]],
      ["today", [7]],
      ["tomorrow", [6]],
      ["week", [5, 4]],
      ["later", [3]],
      ["none", [2]],
      ["closed", [9]],
    ]);
    // On a Sunday tomorrow is in another week.
    const sunday = { ...looker, today: "2027-01-10" };
    expect(
      arrange(issues.slice(5, 7), arrangement({ group: "due" }), sunday, new Map()).map(
        ({ key }) => key,
      ),
    ).toEqual(["today", "tomorrow"]);
  });

  it("offers on a board only empty columns that stand for one day", () => {
    expect(dueColumns({})).toEqual(["today", "tomorrow", "none"]);
    expect(dueColumns({ due: ["week"] })).toEqual(["today", "tomorrow"]);
    expect(dueColumns({ due: ["overdue"] })).toEqual([]);
    expect(dueGroup.options.map((group) => dayIn(group, today))).toEqual([
      undefined,
      "2027-01-06",
      "2027-01-07",
      undefined,
      undefined,
      null,
      undefined,
    ]);
  });
});

describe("the customer of an issue", () => {
  const inProject = issue(5, within(mobile));
  const inPlain = issue(4, within(web));
  const own = issue(3, { companyId: halden });
  const issues = [inProject, inPlain, own, issue(2), issue(1, { companyId: northstar })];

  it("is that of its project, and without one there its own", () => {
    const customers = issues.map((each) => customerOf(each, looker));
    expect(customers).toEqual([northstar, null, halden, null, northstar]);
    const both = [inProject, inPlain].map((each) => ({ ...each, companyId: halden }));
    expect(both.map((each) => customerOf(each, looker))).toEqual([northstar, halden]);
    // What is set on the issue says nothing about what it has from its project.
    expect(both.map((each) => givenCustomerOf(each, looker)?.companyId)).toEqual([
      northstar,
      undefined,
    ]);
  });

  it("is that of its deal, unless its project has one", () => {
    const [free, inPlainProject, covered] = [
      issue(3, { dealId: website, companyId: northstar }),
      issue(2, { dealId: website, ...within(web) }),
      issue(1, { dealId: website, ...within(mobile) }),
    ];
    const all = [free, inPlainProject, covered];
    expect(all.map((each) => customerOf(each, looker))).toEqual([halden, halden, northstar]);
    expect(all.map((each) => givenCustomerOf(each, looker))).toEqual([
      { by: "deal", name: "Website", companyId: halden },
      { by: "deal", name: "Website", companyId: halden },
      { by: "project", name: "Mobile", companyId: northstar },
    ]);
    expect(found(all, { customer: [halden] })).toEqual([3, 2]);
  });

  it("clashes only when the project and the deal both have one", () => {
    expect(clashAt(website, mobile)).toMatchObject({
      project: { name: "Mobile", companyId: northstar },
      deal: { name: "Website", companyId: halden },
    });
    expect([clashAt(portal, mobile), clashAt(website, web), clashAt(null, mobile)]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("follows the project at once, and is its own again when that has none any more", () => {
    const both = { ...inProject, companyId: halden };
    const having = (companyId: string | null) =>
      customerOf(both, {
        ...looker,
        projects: byId([choice(mobile, "Mobile", "in_progress", companyId)]),
      });
    expect([null, northstar, halden, null].map(having)).toEqual([
      halden,
      northstar,
      halden,
      halden,
    ]);
  });

  it("filters by one of several, or by none", () => {
    expect(found(issues, { customer: [northstar] })).toEqual([5, 1]);
    expect(found(issues, { customer: [halden, "none"] })).toEqual([4, 3, 2]);
    expect(found(issues, { customer: [northstar], project: ["none"] })).toEqual([1]);
  });

  it("groups by name, and a board also offers those of open projects", () => {
    const list = [
      [halden, [3]],
      [northstar, [5, 1]],
      ["none", [4, 2]],
    ];
    expect(shape(issues, { group: "customer" })).toEqual(list);
    expect(shape(issues, { group: "customer", layout: "board" })).toEqual(list);
    // The one of a project that is completed is not offered.
    expect(shape([own], { group: "customer", layout: "board" })).toEqual([
      [halden, [3]],
      [northstar, []],
      ["none", []],
    ]);
  });
});

const pick = <Value>(values: ReadonlyArray<Value>, at: number) => values[at % values.length]!;

it("shows the same issues in every grouping, order and layout", () => {
  const issues = Array.from({ length: 200 }, (_, index) =>
    issue(200 - index, {
      status: pick(issueStatus.options, index),
      priority: pick(issuePriority.options, index * 3 + 1),
      assignee: pick([null, { userId: mira, name: "Mira" }, { userId: zoe, name: "Zoe" }], index),
      agentId: pick([null, cleo, scout, null], index),
      labelIds: pick([[], [bug], [design], [bug, design]], index),
      assignment: pick([null, { projectId: web, milestoneId: null }], index),
      companyId: pick([halden, null, northstar], index),
      dueOn: pick([null, "2027-01-05", "2027-01-09"], index),
      position: pick([null, "5", "4"], index),
    }),
  );
  const filter = { ...noFilter, priority: ["high" as const, "none" as const] };
  const names = namesOf(issues);
  for (const view of issueView.options) {
    const filters = [VIEW_FILTER[view], filter];
    const expected = issues
      .filter((each) => filters.every((one) => matches(each, one, looker)))
      .map(({ id }) => id);
    expect(expected.length).toBeGreaterThan(0);
    for (const group of issueGroup.options) {
      for (const order of issueOrder.options) {
        for (const layout of issueLayout.options) {
          const groups = arrange(issues, { filters, group, order, layout }, looker, names);
          const shown = flat(groups).map(({ id }) => id);
          expect(shown).toHaveLength(expected.length);
          expect(new Set(shown)).toEqual(new Set(expected));
        }
      }
    }
  }
});

describe("an order", () => {
  it("goes by priority, by the newest or by the due day, which can be missing", () => {
    const issues = [
      issue(1, { priority: "low", dueOn: "2027-02-01" }),
      issue(2, { priority: "urgent" }),
      issue(3, { priority: "low", dueOn: "2027-01-05" }),
      issue(4, { dueOn: "2027-02-01" }),
    ];
    expect(order(issues, "priority")).toEqual([2, 3, 1, 4]);
    expect(order(issues, "newest")).toEqual([4, 3, 2, 1]);
    expect(order(issues, "due")).toEqual([3, 4, 1, 2]);
    expect(order(issues, "manual")).toEqual([4, 3, 2, 1]);
  });

  it("by hand has room between two issues with the same position", () => {
    const [top, bottom] = [issue(5000), issue(4999)];
    const position = positionBetween(top, bottom);
    const [four, three] = [issue(4, { position }), issue(3, { position })];
    expect(order([top, bottom, four, three], "manual")).toEqual([5000, 4, 3, 4999]);
    const one = issue(1, { position: positionBetween(four, three) });
    expect(order([top, bottom, four, three, one], "manual")).toEqual([5000, 4, 1, 3, 4999]);
  });

  it("by hand takes no more digits than it needs", () => {
    const [low, high] = [issue(1, { position: "1" }), issue(2, { position: "2" })];
    expect(positionBetween(low, high)).toHaveLength(2);
    expect(
      order([high, low, issue(3, { position: positionBetween(low, high) })], "manual"),
    ).toEqual([1, 3, 2]);
  });

  it.each([
    ["to the top", () => 0],
    ["to the bottom", (count: number) => count],
    ["into the gap below the first", () => 1],
    ["into the gap above the last", (count: number) => count - 1],
  ])("by hand holds 2,000 moves %s", (_, placeAmong) => {
    const numbers = Array.from({ length: 2002 }, (__, index) => index + 1);
    let shown = [issue(2_147_483_647), issue(2002)];
    for (const number of numbers.slice(0, 2000)) {
      const at = placeAmong(shown.length);
      const position = positionBetween(shown[at - 1], shown[at]);
      shown = shown.toSpliced(at, 0, issue(number, { position }));
    }
    const expected = shown.map(({ number }) => number);
    expect(order(shown.toReversed(), "manual")).toEqual(expected);
  });
});

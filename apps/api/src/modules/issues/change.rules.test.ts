import type { ProjectChoice } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { plannedValues, wishedBy } from "./change.rules.ts";
import type { ChangeFacts, IssueNow, Wished } from "./change.rules.ts";
import { placeOfNew } from "./place-by-name.rules.ts";
import { customerOfNew } from "./place.rules.ts";
import type { PlaceFacts } from "./place.rules.ts";

const id = (last: number) => `00000000-0000-4000-8000-00000000000${last}`;
const [ana, bug, design, scout] = [id(1), id(2), id(3), id(4)];

const issue: IssueNow = {
  title: "Invoice",
  body: "",
  status: "todo",
  priority: "none",
  assigneeId: null,
  agentId: null,
  dueOn: null,
  labelIds: [bug],
  parent: null,
  pointsTo: [],
  assignment: null,
  dealId: null,
  companyId: null,
  position: null,
};

const project = (id: string, companyId: string | null): ProjectChoice => ({
  id,
  name: id,
  status: "planned",
  leadId: null,
  companyId,
  milestones: [],
});
const projects = [project("web", "northstar"), project("plain", null)];
const facts: PlaceFacts = {
  projects,
  places: {
    projects: new Map(projects.map((each) => [each.id, each])),
    deals: new Map([
      ["portal", { id: "portal", name: "portal", companyId: "northstar", state: "open" }],
      ["shop", { id: "shop", name: "shop", companyId: "halden", state: "open" }],
    ]),
  },
  companies: new Map([
    ["northstar", { id: "northstar", name: "Northstar", trashedAt: null }],
    ["halden", { id: "halden", name: "Halden", trashedAt: null }],
    ["gone", { id: "gone", name: "Gone", trashedAt: new Date(0) }],
  ]),
};
const northstar = { id: "northstar", name: "Northstar" };
const halden = { id: "halden", name: "Halden" };
const within = (projectId: string) => ({ assignment: { projectId, milestoneId: null } });
const known: ChangeFacts = { isRelated: false, isMember: true, labels: [], place: null };
const placed = { ...known, place: facts };

describe("a change of an issue", () => {
  it("is none when everything is so already", () => {
    const same: Wished = { title: "Invoice", status: "todo", labelIds: [bug] };
    expect(plannedValues(issue, same, known)).toMatchObject({ events: [], isChange: false });
    expect(plannedValues(issue, { position: "5" }, known)).toMatchObject({
      events: [],
      isMoved: true,
      text: null,
    });
    expect(plannedValues(issue, { body: "New" }, known)).toMatchObject({
      isMoved: false,
      isChange: true,
      text: { title: "Invoice", body: "New" },
    });
  });

  it("takes an assignee who left off an issue that opens again", () => {
    const closed = { ...issue, status: "done" as const, assigneeId: ana };
    const opened = plannedValues(closed, { status: "todo" }, { ...known, isMember: false });
    expect(opened.values.assigneeId).toBeNull();
    expect(opened.events.map(({ kind }) => kind)).toEqual(["status", "assignee_left"]);
    const canceled = plannedValues(closed, { status: "canceled" }, { ...known, isMember: false });
    expect(canceled.values.assigneeId).toBe(ana);
  });

  it("says which labels go and which come", () => {
    const labels = [
      { id: bug, name: "Bug" },
      { id: design, name: "Design" },
    ];
    expect(plannedValues(issue, { labelIds: [design] }, { ...known, labels }).events).toEqual([
      { kind: "label", detail: { label: labels[0], added: false } },
      { kind: "label", detail: { label: labels[1], added: true } },
    ]);
  });

  it("closes a duplicate, and frees it again with another status", () => {
    const relation = { side: "duplicate_of", number: 7, added: true } as const;
    const closed = plannedValues(issue, { status: "done", relation }, known);
    expect(closed.values.status).toBe("duplicate");
    expect(closed.events.at(-1)).toEqual({ kind: "relation", detail: relation });
    const duplicate: IssueNow = {
      ...issue,
      status: "duplicate",
      pointsTo: [{ kind: "duplicate", number: 7 }],
    };
    expect(plannedValues(duplicate, { status: "todo" }, known).events.at(-1)).toEqual({
      kind: "relation",
      detail: { ...relation, added: false },
    });
  });
});

const plan = (wished: Wished) => () => plannedValues(issue, wished, placed);

describe("the customer of an issue", () => {
  it("follows its project and its deal, and the own one stays for later", () => {
    const own = { ...issue, companyId: "halden" };
    const { values, events } = plannedValues(own, within("web"), placed);
    expect(values).toMatchObject(within("web"));
    expect(values).not.toHaveProperty("companyId");
    expect(plannedValues(own, { dealId: "portal" }, placed).values.dealId).toBe("portal");
    expect(events.at(-1)).toEqual({ kind: "customer", detail: { from: halden, to: northstar } });
    const plain = plannedValues(own, { ...within("plain"), companyId: null }, placed);
    expect(plain.values.companyId).toBeNull();
    const inWeb = { ...issue, ...within("web") };
    expect(plannedValues(inWeb, { assignment: null }, placed).values.assignment).toBeNull();
  });

  it("cannot be of two, another one than the given one, or in Trash", () => {
    expect(plan({ ...within("web"), dealId: "shop" })).toThrow("two_customers");
    expect(plan({ ...within("web"), companyId: "halden" })).toThrow("customer_given");
    expect(plan({ ...within("web"), companyId: null })).toThrow("customer_given");
    expect(plan({ companyId: "gone" })).toThrow("invalid");
    expect(plan(within("nowhere"))).toThrow("invalid");
  });

  it("stops nobody who leaves a project and a deal of two customers as they are", () => {
    const both = { ...issue, ...within("web"), dealId: "shop" };
    expect(plannedValues(both, { ...within("web"), dealId: "shop" }, placed).isChange).toBe(false);
  });

  it("is only set on a new issue where nothing gives one", () => {
    const at = { assignment: null, dealId: null, companyId: "halden" };
    expect(customerOfNew(at, facts)).toBe("halden");
    expect(customerOfNew({ ...at, dealId: "shop" }, facts)).toBeNull();
    expect(customerOfNew({ ...at, ...within("web"), companyId: null }, facts)).toBeNull();
    expect(() => customerOfNew({ ...at, ...within("web") }, facts)).toThrow("customer_given");
    expect(() => customerOfNew({ ...at, dealId: "missing" }, facts)).toThrow("invalid");
  });
});

it("gives a sub-issue the deal and the customer of its parent where they fit", () => {
  const none = { assignment: null, deal: undefined, customer: undefined };
  const parent = { assignment: null, dealId: "shop", companyId: null };
  expect(placeOfNew(none, parent, facts)).toMatchObject({ deal: { id: "shop" }, customer: halden });
  expect(placeOfNew({ ...none, ...within("web") }, parent, facts)).toMatchObject({
    deal: null,
    customer: northstar,
  });
  expect(placeOfNew({ ...none, customer: null }, parent, facts)).toMatchObject({
    deal: null,
    customer: null,
  });
  expect(placeOfNew({ ...none, deal: null }, parent, facts)).toMatchObject({
    place: { dealId: null, companyId: "halden" },
  });
});

const status = (from: IssueNow["status"], to: IssueNow["status"]) =>
  wishedBy({ property: "status", from, to }, issue, false);
const label = (from: string | null, to: string | null) =>
  wishedBy({ property: "label", from, to }, issue, false);

describe("what a person wants", () => {
  it("holds when they saw the value of now or want it", () => {
    expect(status("todo", "done")).toEqual({ status: "done" });
    expect(status("backlog", "todo")).toEqual({ status: "todo" });
    expect(() => status("backlog", "done")).toThrow("changed_elsewhere");
  });

  it("puts one label in the place of another and leaves the others", () => {
    expect(label(null, design)).toEqual({ labelIds: [bug, design] });
    expect(label(bug, design)).toEqual({ labelIds: [design] });
    expect(() => label(design, scout)).toThrow("changed_elsewhere");
  });

  it("begins an issue that an agent gets", () => {
    const change = { property: "agent", from: null, to: scout } as const;
    expect(wishedBy(change, issue, false)).toEqual({ agentId: scout, status: "in_progress" });
    expect(wishedBy(change, { ...issue, status: "in_review" }, false)).toEqual({ agentId: scout });
  });
});

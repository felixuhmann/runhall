import type { CustomerName, DealChoice, IssueFilter, Label, ProjectChoice } from "@company/shared";
import { noCustomerCalled, filterOfCustomers } from "../customers/by-name.rules.ts";
import { projectCalled, noProjectCalled } from "../projects/projects.text.ts";
import { lower, noneCalled, isNone, isAny } from "../tools/wording.text.ts";
import { filterOfPeople, peopleCalled } from "../workspaces/people-by-name.rules.ts";
import type { NamedFilter } from "./issues.schemas.ts";

/** The labels with these names, or why one is not there. */
export function labelsCalled(labels: Array<Label>, given: Array<string>): Array<Label> | string {
  const wanted = new Set(given.map(lower));
  const known = new Set(labels.map(({ name }) => lower(name)));
  const unknown = given.find((name) => !known.has(lower(name)));
  return unknown === undefined
    ? labels.filter(({ name }) => wanted.has(lower(name)))
    : `${noneCalled(
        unknown,
        ["label", "labels"],
        labels.map(({ name }) => name),
      )} create_label makes a new one.`;
}

/** The IDs of the labels with these names, or why one is not there. */
export function filterOfLabels(
  names: Array<string>,
  labels: Array<Label>,
): IssueFilter["label"] | string {
  // A label can really have this name.
  const isAbsent = (name: string) => isNone(name) && !labels.some((it) => isNone(it.name));
  const chosen = labelsCalled(
    labels,
    names.filter((name) => !isAbsent(name)),
  );
  return typeof chosen === "string"
    ? chosen
    : [...(names.some(isAbsent) ? ["none" as const] : []), ...chosen.map(({ id }) => id)];
}

/** A filter with the IDs of whom and what it names, or why one is not there. */
export function filterCalled(
  {
    status = [],
    priority = [],
    assignee = [],
    agent = [],
    label = [],
    project = [],
    deal = [],
    customer = [],
    due = [],
  }: NamedFilter,
  {
    people,
    agents,
    labels,
    projects,
    deals,
    companies,
    me,
  }: {
    people: Array<{ userId: string; name: string }>;
    agents: Array<{ id: string; name: string }>;
    labels: Array<Label>;
    projects: Array<ProjectChoice>;
    deals: ReadonlyMap<string, DealChoice>;
    companies: Array<CustomerName>;
    me: string | null;
  },
): IssueFilter | string {
  const wanted = filterOfPeople(assignee, people, me);
  if (typeof wanted === "string") {
    return wanted;
  }
  const working: IssueFilter["agent"] = [];
  for (const name of agent) {
    const found = isNone(name) ? ["none" as const] : peopleCalled(agents, name).map(({ id }) => id);
    if (found.length === 0) {
      return noneCalled(name, ["agent", "agents"], [...new Set(agents.map((it) => it.name))]);
    }
    working.push(...found);
  }
  const labelled = filterOfLabels(label, labels);
  const unknown = project.find((id) => !isNone(id) && !projectCalled(projects, id));
  if (unknown !== undefined) {
    return noProjectCalled(unknown);
  }
  const missing = deal.find((id) => !isNone(id) && !isAny(id) && !deals.has(lower(id)));
  if (missing !== undefined) {
    return noCustomerCalled(missing, "deal");
  }
  const customers = filterOfCustomers(customer, companies);
  if (typeof customers === "string") {
    return customers;
  }
  return typeof labelled === "string"
    ? labelled
    : {
        status,
        priority,
        assignee: wanted,
        agent: working,
        label: labelled,
        project: project.map(lower),
        deal: deal.map(lower),
        customer: customers,
        due,
      };
}

import type {
  CustomerName,
  DealChoice,
  IssueFilter,
  Label,
  ProjectChoice,
  ProjectKind,
  SalesKind,
} from "@company/shared";
import { literal } from "../search/search.rules.ts";
import type { NamedFilter } from "./issues.schemas.ts";

const NAMES = 50;
const listed = new Intl.ListFormat("en", { type: "conjunction" });
/** Such as “Ana, Ben, and Mira”. */
export const listOf = (names: Array<string>) => listed.format(names);

/** Ends a sentence once, also when the words at its end bring their own full stop. */
export const ended = (sentence: string) => (/[.!?…]$/u.test(sentence) ? sentence : `${sentence}.`);

/** Says that nothing has this name, and which names there are. */
export function noneCalled(
  given: string,
  [one, many]: [
    (
      | "member"
      | "person"
      | "agent"
      | "label"
      | "stage"
      | "project"
      | "field"
      | "choice"
      | "file"
      | "column"
      | "property"
    ),
    string,
  ],
  names: Array<string>,
): string {
  const first = names.length > NAMES ? `The first ${NAMES} ${many} are` : `The ${many} are`;
  const some =
    names.length === 0 ? `There are no ${many}.` : `${first} ${listOf(names.slice(0, NAMES))}.`;
  return `There is no ${one} called “${given}”. ${some}`;
}

/** Those with this name or, when nobody has it, those with this first name. */
export function peopleCalled<Person extends { name: string }>(
  people: Array<Person>,
  given: string,
): Array<Person> {
  const wanted = given.trim().toLowerCase();
  const exact = people.filter(({ name }) => name.toLowerCase() === wanted);
  return exact.length > 0
    ? exact
    : people.filter(({ name }) => name.toLowerCase().split(/\s+/u)[0] === wanted);
}

/**
 * A text in which `@Ana` or `@Ana Rivera` names someone, as it is saved. `unclear` are the names that
 * several people have. An `@` before anything else stays as it is.
 */
export function namingIn(text: string, people: Array<{ userId: string; name: string }>) {
  const names = people
    .flatMap(({ name }) => [name, ...name.split(/\s+/u).slice(0, 1)])
    .toSorted((one, other) => other.length - one.length)
    .map(literal);
  const unclear: Array<string> = [];
  const named = new RegExp(`(?<![\\p{L}\\p{N}_])@(${names.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  const body = text.replaceAll(named, (words, name: string) => {
    const [person, another] = peopleCalled(people, name);
    if (another) {
      unclear.push(name);
    }
    return person ? `<person:${person.userId}>` : words;
  });
  return { body, unclear };
}

/** Names as someone gave them, and what `me` and `none` stand for. */
export const said = (names: Array<string>, own: Record<string, string>) =>
  names.map((name) => own[name.trim().toLowerCase()] ?? name.trim());

const lower = (name: string) => name.trim().toLowerCase();
export const isNone = (name: string) => lower(name) === "none";
export const isAny = (name: string) => lower(name) === "any";

/**
 * The IDs of a filter as people read them. Their names are those of what was found. One of which
 * nothing was found is `one`.
 */
export function idsInWords(
  ids: Array<string>,
  found: Array<string | null>,
  { one, none }: { one: string; none: string },
): Array<string> {
  const names = [...new Set(found.flatMap((name) => name ?? []))];
  const chosen = ids.filter((id) => !isNone(id));
  return [
    ...chosen.map((_, at) => names[at] ?? one),
    ...(chosen.length < ids.length ? [none] : []),
  ];
}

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

/** Several can have one name, so an agent names a project by its ID. */
export const projectCalled = <Project extends { id: string }>(
  projects: Array<Project>,
  id: string,
) => projects.find((project) => project.id === lower(id));
export const noProjectCalled = (id: string, kind: ProjectKind = "project") =>
  `There is no ${kind} with the ID “${id}”. It may be in Trash. Look with find_projects.`;
export const noCustomerCalled = (id: string, kind: SalesKind) =>
  `There is no ${kind} with the ID “${id}”. It may be in Trash. Look with ${kind === "deal" ? "find_deals" : "find_customers"}.`;

/**
 * The IDs of the people with these names, or why one is not there. A name that several people have
 * stands for all of them. `me` is null where several people can write.
 */
export function filterOfPeople(
  names: Array<string>,
  people: Array<{ userId: string; name: string }>,
  me: string | null,
): IssueFilter["assignee"] | string {
  const wanted: IssueFilter["assignee"] = [];
  for (const name of names) {
    const isMe = lower(name) === "me";
    if (isMe && me === null) {
      return "Several people can write in this thread, so “me” is nobody. Give a name.";
    }
    const found = isMe
      ? ["me" as const]
      : isNone(name)
        ? ["none" as const]
        : peopleCalled(people, name).map(({ userId }) => userId);
    if (found.length === 0) {
      return noneCalled(
        name,
        ["person", "people"],
        people.map((it) => it.name),
      );
    }
    wanted.push(...found);
  }
  return wanted;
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

/** The IDs of these companies, or why one is not there. */
export function filterOfCustomers(
  ids: Array<string>,
  companies: Array<CustomerName>,
): IssueFilter["customer"] | string {
  const unknown = ids.find((id) => !isNone(id) && !companies.some((it) => it.id === lower(id)));
  return unknown === undefined ? ids.map(lower) : noCustomerCalled(unknown, "company");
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

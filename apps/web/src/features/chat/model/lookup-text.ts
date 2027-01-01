import type { Lookup, ProjectKind } from "@company/shared";
import { manyCustomers } from "@/features/customers/model/names";

type Of<Kind extends Lookup["kind"]> = Extract<Lookup, { kind: Kind }>;

/** Such as “Looked through issues · Urgent, No assignee”. */
const withFilter = (what: string, filter: Array<string>) =>
  [what, ...(filter.length > 0 ? [filter.join(", ")] : [])].join(" · ");

const aKind: Record<ProjectKind, string> = {
  project: "a project",
  objective: "an objective",
};

/** What a lookup does, while it goes on. */
export function nameOfLookup(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search":
      return `Searching for “${lookup.query}”`;
    case "read":
      return lookup.page ? `Opening “${lookup.page.title}”` : "Opening a page";
    case "step":
      return "Reading an earlier step again";
    case "threads":
      return lookup.query === null
        ? "Looking through threads"
        : `Searching threads for “${lookup.query}”`;
    case "thread":
      return lookup.thread ? `Opening “${lookup.thread.title}”` : "Opening a thread";
    case "routines":
      return "Looking through its routines";
    case "routine":
      return lookup.routine ? `Opening “${lookup.routine.name}”` : "Opening a routine";
    case "issues":
      return withFilter(
        lookup.query === null ? "Looking through issues" : `Searching issues for “${lookup.query}”`,
        lookup.filter,
      );
    case "issue":
      return lookup.issue ? `Opening ${lookup.issue.key}` : "Opening an issue";
    case "projects":
      return withFilter(
        lookup.query === null
          ? `Looking through ${lookup.of}s`
          : `Searching ${lookup.of}s for “${lookup.query}”`,
        lookup.filter,
      );
    case "project":
      return lookup.project ? `Opening “${lookup.project.name}”` : `Opening ${aKind[lookup.of]}`;
    case "customers":
      return withFilter(
        lookup.query === null
          ? `Looking through ${manyCustomers[lookup.of]}`
          : `Searching ${manyCustomers[lookup.of]} for “${lookup.query}”`,
        lookup.filter,
      );
    case "customer":
      return lookup.customer ? `Opening “${lookup.customer.name}”` : `Opening a ${lookup.of}`;
    case "report":
      return withFilter("Reading the sales report", lookup.filter);
    case "skill":
      return lookup.file
        ? `Reading ${lookup.file} of the skill “${lookup.name}”`
        : `Loading the skill “${lookup.name}”`;
    case "skills":
      return `Looking for skills about “${lookup.query}”`;
  }
}

const counted = (count: number | null, one: string, many: string, hasMore = false) =>
  count === null
    ? ""
    : ` · ${count === 1 ? `1 ${one}` : `${count || "no"}${hasMore ? " or more" : ""} ${many}`}`;

/** `query` is null when it asked for no words. */
const searched = (query: string | null, many: string) =>
  query === null ? `Looked through ${many}` : `Searched ${many} for “${query}”`;

/** `name` is undefined until it opens, and when there is none. */
function opened(what: string, name: string | undefined, isDone: boolean): string {
  if (name !== undefined) {
    return `Read ${name}`;
  }
  return isDone ? `Tried ${what} that is not there` : `Opening ${what}`;
}

function labelOfSearch({ query, found, inSales, inRoutines }: Of<"search">): string {
  const pages = found === 0 && inSales + inRoutines > 0 ? "" : counted(found, "page", "pages");
  const sales = inSales > 0 ? ` · ${inSales} in Sales` : "";
  const routines = inRoutines > 0 ? counted(inRoutines, "routine", "routines") : "";
  return `Searched for “${query}”${pages}${sales}${routines}`;
}

function labelOfSkill({ name, file, skill, isDone }: Of<"skill">): string {
  if (!skill) {
    return isDone ? `Tried ${file ?? "a skill"} that is not there` : `Loading ${name}`;
  }
  const what = file ? `${file} of ${skill.name}` : skill.name;
  if ("server" in skill) {
    return `Read ${what} from ${skill.server}`;
  }
  return `${file ? "Read" : "Used"} ${what}, version ${skill.version}`;
}

/** What a lookup was, once it is done. */
export function labelOfLookup(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search":
      return labelOfSearch(lookup);
    case "read":
      return opened("a page", lookup.page?.title, lookup.isDone);
    case "step":
      return "Read an earlier step again";
    case "threads":
      return `${searched(lookup.query, "threads")}${counted(lookup.found, "thread", "threads", lookup.hasMore)}`;
    case "thread":
      return opened(
        "a thread",
        lookup.thread ? `“${lookup.thread.title}”` : undefined,
        lookup.isDone,
      );
    case "routines":
      return `Looked through its routines${counted(lookup.found, "routine", "routines")}`;
    case "routine":
      return opened("a routine", lookup.routine?.name, lookup.isDone);
    case "issues":
      return `${withFilter(searched(lookup.query, "issues"), lookup.filter)}${counted(lookup.found, "issue", "issues")}`;
    case "issue": {
      const { issue, isDone } = lookup;
      return opened("an issue", issue ? `${issue.key} ${issue.title}` : undefined, isDone);
    }
    case "projects": {
      const many = `${lookup.of}s`;
      return `${withFilter(searched(lookup.query, many), lookup.filter)}${counted(lookup.found, lookup.of, many)}`;
    }
    case "project":
      return opened(aKind[lookup.of], lookup.project?.name, lookup.isDone);
    case "customers": {
      const many = manyCustomers[lookup.of];
      return `${withFilter(searched(lookup.query, many), lookup.filter)}${counted(lookup.found, lookup.of, many)}`;
    }
    case "customer":
      return opened(`a ${lookup.of}`, lookup.customer?.name, lookup.isDone);
    case "report":
      return withFilter(`${lookup.isDone ? "Read" : "Reading"} the sales report`, lookup.filter);
    case "skill":
      return labelOfSkill(lookup);
    case "skills":
      return `Looked for skills about “${lookup.query}”${counted(lookup.found, "skill", "skills")}`;
  }
}

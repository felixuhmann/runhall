import type { Lookup, ProjectKind } from "@company/shared";
import { manyCustomers } from "@/features/customers/model/names";

/** Such as “Looked through issues · Urgent, No assignee”. */
const withFilter = (what: string, filter: Array<string>) =>
  [what, ...(filter.length > 0 ? [filter.join(", ")] : [])].join(" · ");

const aKind: Record<ProjectKind, string> = {
  project: "a project",
  objective: "an objective",
};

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

export function labelOfLookup(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search": {
      const { query, found, inSales, inRoutines } = lookup;
      const pages = found === 0 && inSales + inRoutines > 0 ? "" : counted(found, "page", "pages");
      return `Searched for “${query}”${pages}${inSales > 0 ? ` · ${inSales} in Sales` : ""}${inRoutines > 0 ? counted(inRoutines, "routine", "routines") : ""}`;
    }
    case "read":
      return lookup.page
        ? `Read ${lookup.page.title}`
        : lookup.isDone
          ? "Tried a page that is not there"
          : "Opening a page";
    case "step":
      return "Read an earlier step again";
    case "threads": {
      const what =
        lookup.query === null ? "Looked through threads" : `Searched threads for “${lookup.query}”`;
      return `${what}${counted(lookup.found, "thread", "threads", lookup.hasMore)}`;
    }
    case "thread":
      return lookup.thread
        ? `Read “${lookup.thread.title}”`
        : lookup.isDone
          ? "Tried a thread that is not there"
          : "Opening a thread";
    case "routines":
      return `Looked through its routines${counted(lookup.found, "routine", "routines")}`;
    case "routine":
      return lookup.routine
        ? `Read ${lookup.routine.name}`
        : lookup.isDone
          ? "Tried a routine that is not there"
          : "Opening a routine";
    case "issues": {
      const what =
        lookup.query === null ? "Looked through issues" : `Searched issues for “${lookup.query}”`;
      return `${withFilter(what, lookup.filter)}${counted(lookup.found, "issue", "issues")}`;
    }
    case "issue":
      return lookup.issue
        ? `Read ${lookup.issue.key} ${lookup.issue.title}`
        : lookup.isDone
          ? "Tried an issue that is not there"
          : "Opening an issue";
    case "projects": {
      const what =
        lookup.query === null
          ? `Looked through ${lookup.of}s`
          : `Searched ${lookup.of}s for “${lookup.query}”`;
      return `${withFilter(what, lookup.filter)}${counted(lookup.found, lookup.of, `${lookup.of}s`)}`;
    }
    case "project":
      return lookup.project
        ? `Read ${lookup.project.name}`
        : lookup.isDone
          ? `Tried ${aKind[lookup.of]} that is not there`
          : `Opening ${aKind[lookup.of]}`;
    case "customers": {
      const many = manyCustomers[lookup.of];
      const what =
        lookup.query === null ? `Looked through ${many}` : `Searched ${many} for “${lookup.query}”`;
      return `${withFilter(what, lookup.filter)}${counted(lookup.found, lookup.of, many)}`;
    }
    case "customer":
      return lookup.customer
        ? `Read ${lookup.customer.name}`
        : lookup.isDone
          ? `Tried a ${lookup.of} that is not there`
          : `Opening a ${lookup.of}`;
    case "report":
      return withFilter(`${lookup.isDone ? "Read" : "Reading"} the sales report`, lookup.filter);
    case "skill": {
      const { name, file, skill, isDone } = lookup;
      if (!skill) {
        return isDone ? `Tried ${file ?? "a skill"} that is not there` : `Loading ${name}`;
      }
      if ("server" in skill) {
        return file
          ? `Read ${file} of ${skill.name} from ${skill.server}`
          : `Read ${skill.name} from ${skill.server}`;
      }
      return file
        ? `Read ${file} of ${skill.name}, version ${skill.version}`
        : `Used ${skill.name}, version ${skill.version}`;
    }
    case "skills":
      return `Looked for skills about “${lookup.query}”${counted(lookup.found, "skill", "skills")}`;
  }
}

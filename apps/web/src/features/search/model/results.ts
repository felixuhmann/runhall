import type { SearchResults } from "@company/shared";

export const NOTHING_FOUND: SearchResults = {
  pages: [],
  issuePrefix: "",
  issues: [],
  projects: [],
  objectives: [],
  companies: [],
  contacts: [],
  deals: [],
  routines: [],
  threads: [],
};

type Ids = { [List in Exclude<keyof SearchResults, "issuePrefix">]: Array<{ id: string }> };
type Issues = { issues: Array<{ id: string; isExact: boolean }> };

/** Whether someone typed what people call an issue. It stands before everything else then. */
export const namesIssue = ({ issues }: Issues) => issues[0]?.isExact === true;

/** What Enter opens: the first of the first list that has something, in the order of the screen. */
export function bestMatch(found: Ids & Issues): string | undefined {
  const lists = [
    namesIssue(found) ? found.issues : [],
    found.pages,
    found.issues,
    found.projects,
    found.objectives,
    found.companies,
    found.contacts,
    found.deals,
    found.routines,
    found.threads,
  ];
  return lists.find((list) => list.length > 0)?.[0]?.id;
}

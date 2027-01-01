import { useNavigate } from "react-router";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useSearch } from "@/features/search/hooks/use-search";
import { namesIssue } from "@/features/search/model/results";
import { explain } from "@/lib/api/explain";
import { commandsFor } from "./commands.ts";
import type { New } from "./commands.ts";
import {
  IssueResults,
  PageResults,
  ProjectResults,
  RoutineResults,
  SalesResults,
  ThreadResults,
} from "./search-results.tsx";

const emptyText = ({ error, isSettled, query }: ReturnType<typeof useSearch>) => {
  if (error) {
    return explain(error);
  }
  return isSettled ? `Nothing found for “${query}”.` : "Searching…";
};

/** What someone types, what fits it, and where they can go without a search. */
export function SearchPanel({
  workspaceId,
  onNew,
  onDone,
}: {
  workspaceId: string;
  onNew: (kind: New) => void;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const search = useSearch(workspaceId);
  const { text, found, selected } = search;
  const commands = commandsFor(workspaceId, text);
  const isNamed = namesIssue(found);
  const results = {
    workspaceId,
    onOpen: (path: string) => {
      onDone();
      void navigate(path);
    },
  };
  const issues = <IssueResults {...results} found={found.issues} prefix={found.issuePrefix} />;
  return (
    <Command
      shouldFilter={false}
      label="Search"
      value={selected}
      onValueChange={search.select}
      onKeyDown={(event) => {
        // These results are of the words before. A screen fits the words of now.
        const isCommand = commands.some(({ label }) => label === selected);
        if (event.key === "Enter" && search.isOld && !isCommand) {
          event.preventDefault();
        }
      }}
    >
      <CommandInput
        value={text}
        onValueChange={search.setText}
        maxLength={200}
        placeholder="Search pages, issues, projects, sales, routines and threads, or go to…"
      />
      <CommandList>
        <CommandEmpty>{emptyText(search)}</CommandEmpty>
        {isNamed ? issues : null}
        <PageResults {...results} found={found.pages} />
        {isNamed ? null : issues}
        <ProjectResults {...results} kind="project" found={found.projects} />
        <ProjectResults {...results} kind="objective" found={found.objectives} />
        <SalesResults {...results} kind="company" found={found.companies} />
        <SalesResults {...results} kind="contact" found={found.contacts} />
        <SalesResults {...results} kind="deal" found={found.deals} />
        <RoutineResults {...results} found={found.routines} />
        <ThreadResults {...results} found={found.threads} />
        {commands.length > 0 ? (
          <CommandGroup heading="Go to">
            {commands.map(({ label, icon: Icon, ...command }) => (
              <CommandItem
                key={label}
                value={label}
                onSelect={() => {
                  if ("to" in command) {
                    results.onOpen(command.to);
                  } else {
                    onDone();
                    onNew(command.makes);
                  }
                }}
              >
                <Icon aria-hidden />
                {label}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
      </CommandList>
    </Command>
  );
}

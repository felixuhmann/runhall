import { useQuery } from "@tanstack/react-query";
import { CircleSlash } from "lucide-react";
import { useState } from "react";
import { SearchBox, SearchDialog, SearchOption } from "@/components/common/search-list";
import { CommandItem } from "@/components/ui/command";
import { issuesQuery } from "@/features/issues/api/queries";
import { IssueLabel } from "@/features/issues/components/issue-label";
import { matchingIssues } from "@/features/issues/model/arrangement";
import { useShell } from "@/hooks/use-shell";

const MOST = 50;

/** Finds one issue by its key or its title. */
export function IssuePicker({
  title,
  without,
  none,
  onPick,
  onClose,
}: {
  /** What the chosen issue is for. */
  title: string;
  without: ReadonlySet<number>;
  /** Offers to choose none, in these words. */
  none?: string | undefined;
  onPick: (number: number | null) => void;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const [text, setText] = useState("");
  const query = useQuery(issuesQuery(workspace.id));
  const others = query.data?.issues.filter(({ number }) => !without.has(number)) ?? [];
  const found = matchingIssues(others, workspace.issuePrefix, text);
  const pick = (number: number | null) => {
    onClose();
    onPick(number);
  };
  return (
    <SearchDialog
      title={title}
      description="Choose an issue."
      query={query}
      failed="The issues did not load."
      onClose={onClose}
    >
      {() => (
        <SearchBox
          label={title}
          placeholder={`${title}…`}
          text={text}
          onText={setText}
          empty="No issue matches."
          footer={
            found.length > MOST ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">
                These are {MOST} of {found.length}. Type more to find the others.
              </p>
            ) : null
          }
        >
          {none && !text.trim() ? (
            <SearchOption
              value="none"
              icon={<CircleSlash aria-hidden />}
              onChoose={() => {
                pick(null);
              }}
            >
              {none}
            </SearchOption>
          ) : null}
          {found.slice(0, MOST).map((issue) => (
            <CommandItem
              key={issue.id}
              value={issue.id}
              onSelect={() => {
                pick(issue.number);
              }}
            >
              <IssueLabel {...issue} />
            </CommandItem>
          ))}
        </SearchBox>
      )}
    </SearchDialog>
  );
}

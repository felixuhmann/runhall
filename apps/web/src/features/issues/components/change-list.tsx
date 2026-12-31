import type { ChangeIssueInput, IssueSummary } from "@company/shared";
import { FirstOptions } from "@/components/common/first-options";
import type { Option } from "@/components/common/picker";
import { SearchList, SearchOption } from "@/components/common/search-list";
import { CommandGroup } from "@/components/ui/command";
import type { IssueEdit } from "@/features/issues/api/mutations";

export interface ChangeListProps {
  title: string;
  issues: Array<IssueSummary>;
  /** Gets no edit for an issue that has the value already. */
  onChoose: (edits: Array<IssueEdit>) => void;
}

/** The values that these issues can get instead of theirs. */
export function ChangeList<Value extends string | null>({
  title,
  issues,
  options,
  readValue,
  change,
  onChoose,
}: ChangeListProps & {
  options: Array<Option<Value>>;
  readValue: (issue: IssueSummary) => Value;
  change: (from: Value, to: Value, issue: IssueSummary) => ChangeIssueInput;
}) {
  return (
    <SearchList label={title} placeholder={`${title}…`} empty={() => "Nothing has this name."}>
      {(typed) => {
        const wanted = typed.toLowerCase();
        return (
          <CommandGroup>
            <FirstOptions
              options={options.filter(({ label }) => label.toLowerCase().includes(wanted))}
            >
              {({ value, label, icon }) => (
                <SearchOption
                  key={value}
                  value={value ?? "none"}
                  icon={icon}
                  isChosen={issues.every((issue) => readValue(issue) === value)}
                  onChoose={() => {
                    onChoose(
                      issues
                        .filter((issue) => readValue(issue) !== value)
                        .map((issue) => ({ issue, input: change(readValue(issue), value, issue) })),
                    );
                  }}
                >
                  {label}
                </SearchOption>
              )}
            </FirstOptions>
          </CommandGroup>
        );
      }}
    </SearchList>
  );
}

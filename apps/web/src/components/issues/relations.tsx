import { issueKey, relationSide } from "@company/shared";
import type { ChangeIssueInput, Issue, IssueSide, RelationSide } from "@company/shared";
import { Ban, CircleEqual, Hand, Link2, Plus, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { PendingButton } from "@/components/buttons";
import { StatusIcon } from "@/components/issues/icons";
import { IssuePicker } from "@/components/issues/issue-picker";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIssueEdit } from "@/hooks/use-issue-edit";
import { useShell } from "@/hooks/use-shell";
import { issuePath, statusName } from "@/lib/issues";
import type { View } from "@/lib/issues";

const GROUPS: Array<[Exclude<IssueSide, "parent" | "child">, string]> = [
  ["blocked_by", "Blocked by"],
  ["blocks", "Blocks"],
  ["related", "Related"],
  ["duplicate_of", "Duplicate of"],
  ["duplicated_by", "Duplicates"],
];
const CHOICES: Array<[RelationSide, string, LucideIcon]> = [
  ["blocked_by", "Blocked by", Ban],
  ["blocks", "Blocks", Hand],
  ["related", "Related to", Link2],
  ["duplicate_of", "Duplicate of", CircleEqual],
];

const relation = (side: RelationSide, other: number, to: boolean): ChangeIssueInput => ({
  property: "relation",
  side,
  other,
  from: !to,
  to,
});

/** What other issues are to this one, beside its parent and its sub-issues. */
export function Relations({ issue, view }: { issue: Issue; view: View }) {
  const { workspace } = useShell();
  const [side, setSide] = useState<RelationSide>("blocked_by");
  const [isPicking, setIsPicking] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const { send, sent, refusal, forget } = useIssueEdit(issue, (input: ChangeIssueInput) => input);
  const othersAt = (wanted: IssueSide) =>
    issue.related.flatMap(({ side: each, issue: other }) => (each === wanted ? [other] : []));
  const isDuplicate = issue.links.some(({ kind }) => kind === "duplicate");
  const choices = CHOICES.filter(([each]) => each !== "duplicate_of" || !isDuplicate);
  return (
    <section aria-label="Relations" className="mt-6 grid content-start gap-4 text-sm">
      {GROUPS.map(([group, name]) => {
        const others = othersAt(group);
        const removable = relationSide.safeParse(group).data;
        return others.length > 0 ? (
          <div key={group} className="grid grid-cols-1 gap-1">
            <h2 className="text-muted-foreground">{name}</h2>
            <ul aria-label={name}>
              {others.map(({ id, number, title, status }) => {
                const key = issueKey(workspace.issuePrefix, number);
                return (
                  <li key={id} className="flex min-h-8 items-center gap-1">
                    <Link
                      to={issuePath(workspace.id, number, view)}
                      title={title}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <StatusIcon status={status} />
                      <span className="sr-only">{statusName[status]}</span>
                      <span className="shrink-0 text-muted-foreground tabular-nums">{key}</span>
                      <span className="truncate">{title}</span>
                    </Link>
                    {removable ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${key} from ${name}`}
                        title="Remove"
                        disabled={sent !== null}
                        onClick={() => {
                          send(relation(removable, number, false), {
                            onSuccess: () => addButton.current?.focus(),
                          });
                        }}
                      >
                        <X aria-hidden />
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null;
      })}
      <div className="grid justify-items-start gap-1">
        <DropdownMenu
          onOpenChange={(isOpen) => {
            if (isOpen) {
              forget();
            }
          }}
        >
          <DropdownMenuTrigger
            render={
              <PendingButton
                ref={addButton}
                icon={Plus}
                pending={sent !== null}
                variant="ghost"
                size="sm"
                className="-ml-2.5"
              />
            }
          >
            Add relation
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-48">
            {choices.map(([each, name, Icon]) => (
              <DropdownMenuItem
                key={each}
                onClick={() => {
                  setSide(each);
                  setIsPicking(true);
                }}
              >
                <Icon />
                {name}…
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {refusal ? (
          <p role="alert" className="text-destructive wrap-anywhere">
            {refusal}
          </p>
        ) : null}
      </div>
      <IssuePicker
        title={`${issueKey(workspace.issuePrefix, issue.number)}: ${CHOICES.find(([each]) => each === side)?.[1] ?? ""}`}
        isOpen={isPicking}
        onOpenChange={setIsPicking}
        without={new Set([issue.number, ...othersAt(side).map(({ number }) => number)])}
        onPick={(other) => {
          if (other !== null) {
            send(relation(side, other, true));
          }
        }}
      />
    </section>
  );
}

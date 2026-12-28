import { issueKey } from "@company/shared";
import type { ChangeIssueInput, Issue, IssueStatus, RelationSide } from "@company/shared";
import { Ban, CircleEqual, Hand, Link2, Plus, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { PendingButton } from "@/components/buttons";
import { IssueLabel } from "@/components/issues/issue-label";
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
import { issuePath } from "@/lib/issues";
import type { View } from "@/lib/issues";

type Side =
  | { side: RelationSide; name: string; icon: LucideIcon }
  /** Only the duplicate itself can change this, so here nobody adds or removes it. */
  | { side: "duplicated_by"; name: string; icon: null };
const SIDES: Array<Side> = [
  { side: "blocked_by", name: "Blocked by", icon: Ban },
  { side: "blocks", name: "Blocks", icon: Hand },
  { side: "related", name: "Related", icon: Link2 },
  { side: "duplicate_of", name: "Duplicate of", icon: CircleEqual },
  { side: "duplicated_by", name: "Duplicates", icon: null },
];

/** What other issues are to this one, beside its parent and its sub-issues. */
export function Relations({ issue, view }: { issue: Issue; view: View }) {
  const { workspace } = useShell();
  /** What the person is choosing an issue for, and the status they saw when they began. */
  const [picking, setPicking] = useState<{
    side: RelationSide;
    name: string;
    status: IssueStatus;
  } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const { send, sent, refusal, forget } = useIssueEdit(issue, (input: ChangeIssueInput) => input);
  const othersAt = (wanted: Side["side"]) =>
    issue.relations.flatMap(({ side, issue: other }) => (side === wanted ? [other] : []));
  const isDuplicate = issue.pointsTo.some(({ kind }) => kind === "duplicate");
  return (
    <section aria-label="Relations" className="mt-6 grid content-start gap-4 text-sm">
      {SIDES.map(({ side, name, icon }) => {
        const others = othersAt(side);
        return others.length > 0 ? (
          <div key={side} className="grid grid-cols-1 gap-1">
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
                      <IssueLabel number={number} title={title} status={status} />
                    </Link>
                    {icon ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${key} from ${name}`}
                        title="Remove"
                        disabled={sent !== null}
                        onClick={() => {
                          send(
                            {
                              property: "relation",
                              side,
                              other: number,
                              added: false,
                              status: issue.status,
                            },
                            { onSuccess: () => addButton.current?.focus() },
                          );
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
            {SIDES.map(({ side, name, icon: Icon }) =>
              Icon && !(side === "duplicate_of" && isDuplicate) ? (
                <DropdownMenuItem
                  key={side}
                  onClick={() => {
                    setPicking({ side, name, status: issue.status });
                  }}
                >
                  <Icon />
                  {name}…
                </DropdownMenuItem>
              ) : null,
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {refusal ? (
          <p role="alert" className="text-destructive wrap-anywhere">
            {refusal}
          </p>
        ) : null}
      </div>
      {picking ? (
        <IssuePicker
          title={`${issueKey(workspace.issuePrefix, issue.number)}: ${picking.name}`}
          without={new Set([issue.number, ...othersAt(picking.side).map(({ number }) => number)])}
          onPick={(other) => {
            if (other !== null) {
              const { side, status } = picking;
              send({ property: "relation", side, other, added: true, status });
            }
          }}
          onClose={() => {
            setPicking(null);
          }}
        />
      ) : null}
    </section>
  );
}

import { issueKey, sideName } from "@company/shared";
import type { Issue, IssueStatus, RelationSide } from "@company/shared";
import { Ban, CircleEqual, Hand, Link2, Plus, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IssueLabel } from "@/features/issues/components/issue-label";
import { IssuePicker } from "@/features/issues/components/issue-picker";
import { useIssueAddress } from "@/features/issues/hooks/use-issue-address";
import { useIssueEdit } from "@/features/issues/hooks/use-issue-edit";
import { issuePath } from "@/features/issues/model/address";
import { useShell } from "@/hooks/use-shell";

type Side =
  | { side: RelationSide; icon: LucideIcon }
  /** Only the duplicate itself can change this, so here nobody adds or removes it. */
  | { side: "duplicated_by"; icon: null };
const SIDES: Array<Side> = [
  { side: "blocked_by", icon: Ban },
  { side: "blocks", icon: Hand },
  { side: "related", icon: Link2 },
  { side: "duplicate_of", icon: CircleEqual },
  { side: "duplicated_by", icon: null },
];

/** What other issues are to this one, beside its parent and its sub-issues. */
export function Relations({ issue }: { issue: Issue }) {
  const { workspace } = useShell();
  const { address } = useIssueAddress();
  /** What the person is choosing an issue for, and the status they saw when they began. */
  const [picking, setPicking] = useState<{
    side: RelationSide;
    status: IssueStatus;
  } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const { send, isPending, refusal, forget } = useIssueEdit(issue);
  const othersAt = (wanted: Side["side"]) =>
    issue.relations.flatMap(({ side, issue: other }) => (side === wanted ? [other] : []));
  const remove = async (side: RelationSide, other: number) => {
    const { status } = issue;
    if (await send({ property: "relation", side, other, added: false, status })) {
      addButton.current?.focus();
    }
  };
  const isDuplicate = issue.pointsTo.some(({ kind }) => kind === "duplicate");
  return (
    <section aria-label="Relations" className="mt-6 grid content-start gap-4 text-sm">
      {SIDES.map(({ side, icon }) => {
        const name = sideName[side];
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
                      to={issuePath(workspace.id, number, address)}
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
                        disabled={isPending}
                        onClick={() => {
                          void remove(side, number);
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
                pending={isPending}
                variant="ghost"
                size="sm"
                className="-ml-2.5"
              />
            }
          >
            Add relation
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-48">
            {SIDES.map(({ side, icon: Icon }) =>
              Icon && !(side === "duplicate_of" && isDuplicate) ? (
                <DropdownMenuItem
                  key={side}
                  onClick={() => {
                    setPicking({ side, status: issue.status });
                  }}
                >
                  <Icon />
                  {sideName[side]}…
                </DropdownMenuItem>
              ) : null,
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {refusal ? (
          <p role="alert" className="wrap-anywhere text-destructive">
            {refusal}
          </p>
        ) : null}
      </div>
      {picking ? (
        <IssuePicker
          title={`${issueKey(workspace.issuePrefix, issue.number)}: ${sideName[picking.side]}`}
          without={new Set([issue.number, ...othersAt(picking.side).map(({ number }) => number)])}
          onPick={(other) => {
            if (other !== null) {
              const { side, status } = picking;
              void send({ property: "relation", side, other, added: true, status });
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

import { issueKey, sideName } from "@company/shared";
import type { Issue, IssueStatus, IssueSummary, RelationSide } from "@company/shared";
import { Ban, CircleEqual, Hand, Link2, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { QuietButton } from "@/components/common/buttons";
import { SmallError } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { SideSection, SideTitle } from "@/components/common/side-section";
import { TextLink } from "@/components/common/text-link";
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
    <SideSection label="Relations" title={null} className="gap-4">
      {SIDES.map(({ side, icon }) => {
        const others = othersAt(side);
        return others.length > 0 ? (
          <RelatedIssues
            key={side}
            name={sideName[side]}
            issues={others}
            isPending={isPending}
            onRemove={
              icon &&
              ((number) => {
                void remove(side, number);
              })
            }
          />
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
          <DropdownMenuTrigger render={<QuietButton ref={addButton} pending={isPending} />}>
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
        <SmallError>{refusal}</SmallError>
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
    </SideSection>
  );
}

/** The other issues that are one thing to this one. */
function RelatedIssues({
  name,
  issues,
  isPending,
  onRemove,
}: {
  name: string;
  issues: Array<Pick<IssueSummary, "id" | "number" | "title" | "status">>;
  isPending: boolean;
  /** Null where nobody can remove one. */
  onRemove: ((number: number) => void) | null;
}) {
  const { workspace } = useShell();
  const { address } = useIssueAddress();
  return (
    <div className="grid grid-cols-1 gap-1">
      <SideTitle>{name}</SideTitle>
      <ul aria-label={name}>
        {issues.map(({ id, number, title, status }) => (
          <li key={id} className="flex min-h-8 items-center gap-1">
            <TextLink
              to={issuePath(workspace.id, number, address)}
              title={title}
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <IssueLabel number={number} title={title} status={status} />
            </TextLink>
            {onRemove ? (
              <IconButton
                label={`Remove ${issueKey(workspace.issuePrefix, number)} from ${name}`}
                disabled={isPending}
                onClick={() => {
                  onRemove(number);
                }}
              >
                <X aria-hidden />
              </IconButton>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

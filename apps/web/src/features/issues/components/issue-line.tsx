import { NOBODY } from "@company/shared";
import type { IssueSummary } from "@company/shared";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { IssueLabel } from "@/features/issues/components/issue-label";
import { issuePath } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { useShell } from "@/hooks/use-shell";

/** An issue in a short list on another screen. `address` is the list that it leads back to. */
export function IssueLine({
  issue: { number, title, status, assignee },
  address,
  children,
}: {
  issue: Pick<IssueSummary, "number" | "title" | "status" | "assignee">;
  address: Partial<IssueAddress>;
  /** Stands before the assignee. */
  children?: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <li>
      <Link
        to={issuePath(workspace.id, number, address)}
        title={title}
        className="flex h-10 items-center gap-3 pr-3 pl-4 outline-none hover:bg-muted/40 focus-visible:bg-muted"
      >
        <IssueLabel number={number} title={title} status={status} />
        <span className="ml-auto flex shrink-0 items-center gap-3">
          {children}
          <span title={assignee?.name ?? NOBODY}>
            <AssigneeIcon name={assignee?.name} />
          </span>
        </span>
        <span className="sr-only">{assignee?.name ?? NOBODY}</span>
      </Link>
    </li>
  );
}

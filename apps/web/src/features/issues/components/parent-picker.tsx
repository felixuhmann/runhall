import { NO_PARENT, issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, GitBranch } from "lucide-react";
import { useState } from "react";
import { IconLink } from "@/components/common/icon-button";
import { pickerTrigger } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { Button } from "@/components/ui/button";
import { issuesQuery } from "@/features/issues/api/queries";
import { IssueLabel } from "@/features/issues/components/issue-label";
import { IssuePicker } from "@/features/issues/components/issue-picker";
import { useIssueAddress } from "@/features/issues/hooks/use-issue-address";
import { issuePath } from "@/features/issues/model/address";
import { withinIssue } from "@/features/issues/model/relations";
import { useShell } from "@/hooks/use-shell";

/**
 * A parent in Trash shows as none, and choosing another one still replaces it. The list names only
 * one that is chosen and not saved yet, because it can be older than the issue.
 */
export function ParentPicker({
  issue,
  value,
  onChange,
  onOpen,
}: Omit<PickerProps<number | null>, "isPlain"> & { issue: Issue }) {
  const { workspace } = useShell();
  const { address } = useIssueAddress();
  const { data } = useQuery(issuesQuery(workspace.id));
  /** The parent when the picker opened, or null while it is closed. */
  const [open, setOpen] = useState<{ seen: number | null } | null>(null);
  const all = data?.issues ?? [];
  const parent =
    value === issue.parent
      ? issue.relations.find(({ side }) => side === "parent")?.issue
      : all.find(({ number }) => number === value);
  const key = parent ? issueKey(workspace.issuePrefix, parent.number) : "";
  return (
    <>
      <Button
        {...pickerTrigger("Parent", parent ? `${key} ${parent.title}` : NO_PARENT, true)}
        onClick={() => {
          setOpen({ seen: value });
          onOpen?.();
        }}
      >
        {parent ? (
          <IssueLabel {...parent} />
        ) : (
          <>
            <GitBranch aria-hidden />
            <span className="truncate">{NO_PARENT}</span>
          </>
        )}
      </Button>
      {parent ? (
        <IconLink
          icon={ArrowUpRight}
          label={`Open ${key}`}
          to={issuePath(workspace.id, parent.number, address)}
        />
      ) : null}
      {open ? (
        <IssuePicker
          title={`Choose the parent of ${issueKey(workspace.issuePrefix, issue.number)}`}
          without={withinIssue(all, issue.number)}
          none={open.seen === null ? undefined : NO_PARENT}
          onPick={(next) => {
            if (next !== open.seen) {
              onChange(next, open.seen);
            }
          }}
          onClose={() => {
            setOpen(null);
          }}
        />
      ) : null}
    </>
  );
}

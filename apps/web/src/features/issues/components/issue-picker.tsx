import { NO_PARENT, issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CircleSlash, GitBranch, RotateCcw } from "lucide-react";
import { useState } from "react";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText, Loading } from "@/components/common/feedback";
import { pickerTrigger } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { issuesQuery } from "@/features/issues/api/queries";
import { IssueLabel } from "@/features/issues/components/issue-label";
import { useIssueAddress } from "@/features/issues/hooks/use-issue-address";
import { issuePath } from "@/features/issues/model/address";
import { matchingIssues } from "@/features/issues/model/arrangement";
import { withinIssue } from "@/features/issues/model/relations";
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
  const { data, error, isFetching, refetch } = useQuery(issuesQuery(workspace.id));
  const others = data?.issues.filter(({ number }) => !without.has(number)) ?? [];
  const found = matchingIssues(others, workspace.issuePrefix, text);
  const pick = (number: number | null) => {
    onClose();
    onPick(number);
  };
  return (
    <CommandDialog open onOpenChange={onClose} title={title} description="Choose an issue.">
      {data ? (
        <Command shouldFilter={false} label={title}>
          <CommandInput value={text} onValueChange={setText} placeholder={`${title}…`} />
          <CommandList>
            <CommandEmpty>No issue matches.</CommandEmpty>
            {none && !text.trim() ? (
              <CommandItem
                value="none"
                onSelect={() => {
                  pick(null);
                }}
              >
                <CircleSlash aria-hidden />
                {none}
              </CommandItem>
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
          </CommandList>
          {found.length > MOST ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              These are {MOST} of {found.length}. Type more to find the others.
            </p>
          ) : null}
        </Command>
      ) : error ? (
        <div className="grid justify-items-start gap-3 p-4">
          <ErrorText>The issues did not load.</ErrorText>
          <PendingButton icon={RotateCcw} pending={isFetching} onClick={() => void refetch()}>
            Try again
          </PendingButton>
        </div>
      ) : (
        <Loading />
      )}
    </CommandDialog>
  );
}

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
        <LinkButton
          icon={ArrowUpRight}
          variant="ghost"
          size="icon-sm"
          title={`Open ${key}`}
          to={issuePath(workspace.id, parent.number, address)}
        >
          <span className="sr-only">Open {key}</span>
        </LinkButton>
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

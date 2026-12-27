import { issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CircleSlash, GitBranch, RotateCcw } from "lucide-react";
import { useState } from "react";
import { LinkButton, PendingButton } from "@/components/buttons";
import { ErrorText, Loading } from "@/components/feedback";
import { StatusIcon } from "@/components/issues/icons";
import { trigger } from "@/components/issues/pickers";
import type { PickerProps } from "@/components/issues/pickers";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useShell } from "@/hooks/use-shell";
import { issuePath, statusName } from "@/lib/issues";
import type { View } from "@/lib/issues";
import { issuesQuery } from "@/lib/queries";
import { withinIssue } from "@/lib/relations";

const MOST = 50;

interface Props {
  /** What the chosen issue is for. */
  title: string;
  without: ReadonlySet<number>;
  /** Offers to choose none, in these words. */
  none?: string | undefined;
  onPick: (number: number | null) => void;
}

/** Finds one issue by its key or its title. */
export function IssuePicker({
  isOpen,
  onOpenChange,
  onPick,
  ...rest
}: Props & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={onOpenChange}
      title={rest.title}
      description="Choose an issue."
    >
      <Choices
        {...rest}
        onPick={(number) => {
          onOpenChange(false);
          onPick(number);
        }}
      />
    </CommandDialog>
  );
}

function Choices({ title, without, none, onPick }: Props) {
  const { workspace } = useShell();
  const [text, setText] = useState("");
  const { data, error, isFetching, refetch } = useQuery(issuesQuery(workspace.id));
  if (!data) {
    return error ? (
      <div className="grid justify-items-start gap-3 p-4">
        <ErrorText>The issues did not load.</ErrorText>
        <PendingButton icon={RotateCcw} pending={isFetching} onClick={() => void refetch()}>
          Try again
        </PendingButton>
      </div>
    ) : (
      <Loading />
    );
  }
  const wanted = text.trim().toLowerCase();
  const found = data.issues
    .filter(({ number }) => !without.has(number))
    .map((issue) => ({ ...issue, key: issueKey(workspace.issuePrefix, issue.number) }))
    .filter(({ key, title: name }) => `${key} ${name}`.toLowerCase().includes(wanted));
  const isNamed = ({ key, number }: (typeof found)[number]) =>
    key.toLowerCase() === wanted || String(number) === wanted;
  const shown = [...found.filter(isNamed), ...found.filter((issue) => !isNamed(issue))];
  return (
    <Command shouldFilter={false} label={title}>
      <CommandInput value={text} onValueChange={setText} placeholder={`${title}…`} />
      <CommandList>
        <CommandEmpty>No issue matches.</CommandEmpty>
        {none && !wanted ? (
          <CommandItem
            value="none"
            onSelect={() => {
              onPick(null);
            }}
          >
            <CircleSlash aria-hidden />
            {none}
          </CommandItem>
        ) : null}
        {shown.slice(0, MOST).map(({ id, key, number, title: name, status }) => (
          <CommandItem
            key={id}
            value={id}
            onSelect={() => {
              onPick(number);
            }}
          >
            <StatusIcon status={status} />
            <span className="sr-only">{statusName[status]}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">{key}</span>
            <span className="truncate">{name}</span>
          </CommandItem>
        ))}
      </CommandList>
      {shown.length > MOST ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          These are {MOST} of {shown.length}. Type more to find the others.
        </p>
      ) : null}
    </Command>
  );
}

const NO_PARENT = "No parent";

/** A parent in Trash shows as none, and choosing another one still replaces it. */
export function ParentPicker({
  issue,
  view,
  value,
  onChange,
  onOpen,
}: Omit<PickerProps<number | null>, "isPlain"> & { issue: Issue; view: View }) {
  const { workspace } = useShell();
  const { data } = useQuery(issuesQuery(workspace.id));
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  const all = data?.issues ?? [];
  const parent =
    issue.related.find(({ side, issue: { number } }) => side === "parent" && number === value)
      ?.issue ?? all.find(({ number }) => number === value);
  const key = parent && issueKey(workspace.issuePrefix, parent.number);
  return (
    <>
      <Button
        {...trigger("Parent", parent ? `${key} ${parent.title}` : NO_PARENT, true)}
        onClick={() => {
          setSeen(value);
          setIsOpen(true);
          onOpen?.();
        }}
      >
        {parent ? <StatusIcon status={parent.status} /> : <GitBranch aria-hidden />}
        {parent ? (
          <>
            <span className="text-muted-foreground tabular-nums">{key}</span>
            <span className="truncate">{parent.title}</span>
          </>
        ) : (
          <span className="truncate">{NO_PARENT}</span>
        )}
      </Button>
      {parent ? (
        <LinkButton
          icon={ArrowUpRight}
          variant="ghost"
          size="icon-sm"
          title={`Open ${key}`}
          to={issuePath(workspace.id, parent.number, view)}
        >
          <span className="sr-only">Open {key}</span>
        </LinkButton>
      ) : null}
      <IssuePicker
        title={`Choose the parent of ${issueKey(workspace.issuePrefix, issue.number)}`}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        without={withinIssue(all, issue.number)}
        none={seen === null ? undefined : NO_PARENT}
        onPick={(next) => {
          if (next !== seen) {
            onChange(next, seen);
          }
        }}
      />
    </>
  );
}

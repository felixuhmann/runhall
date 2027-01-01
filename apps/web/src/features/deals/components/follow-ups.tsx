import { isLate, isOpen, issueKey } from "@company/shared";
import type { ChangeIssueInput, Deal, IssueSummary, NamedAgent } from "@company/shared";
import { cn } from "cn";
import { ChevronDown, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { ListCard } from "@/components/common/list-card";
import { TextLink } from "@/components/common/text-link";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { NextFollowUp } from "@/features/deals/components/next-follow-up";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import { followUpsAddress, issuePath } from "@/features/issues/model/address";
import { DuePicker } from "@/features/issues/parts/pickers";
import { useEdits } from "@/features/issues/parts/use-edits";
import { useIssueForm } from "@/features/issues/parts/use-issue-form";
import { AgentFace } from "@/features/people/parts/names";
import { AssigneePicker } from "@/features/people/parts/person-picker";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell, useToday } from "@/hooks/use-shell";

/** What to do next on a deal: its issues. */
export function FollowUps({ deal: { id, state } }: { deal: Deal }) {
  const { query, followUps, finishedOf } = useFollowUps();
  const { edit, running } = useEdits();
  const open = followUps.get(id) ?? [];
  const finished = finishedOf(id);
  const line = (issue: IssueSummary) => (
    <FollowUpLine
      key={issue.id}
      issue={issue}
      agent={query.data?.agents.find((agent) => agent.id === issue.agentId)}
      isBusy={running.has(issue.id)}
      edit={(input) => void edit([{ issue, input }])}
    />
  );
  const count = <span className="text-muted-foreground tabular-nums">{open.length}</span>;
  const none = state === "open" ? <NextFollowUp next={undefined} /> : null;
  return (
    <Loaded query={query}>
      {() => (
        <ListCard title="Follow-ups" className="@container" head={open.length > 0 ? count : none}>
          {open.length > 0 ? <ul className="divide-y border-t">{open.map(line)}</ul> : null}
          <NewFollowUp dealId={id} />
          {finished.length > 0 ? (
            <div className="border-t">
              <Collapsible>
                <CollapsibleTrigger
                  render={
                    <Button variant="ghost" size="sm" className="group/finished mx-1.5 my-1" />
                  }
                >
                  <ChevronDown
                    aria-hidden
                    data-icon="inline-start"
                    className="group-data-panel-open/finished:rotate-180"
                  />
                  {finished.length} finished
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul aria-label="Finished follow-ups" className="divide-y border-t">
                    {finished.map(line)}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            </div>
          ) : null}
        </ListCard>
      )}
    </Loaded>
  );
}

function FollowUpLine({
  issue,
  agent,
  isBusy,
  edit,
}: {
  issue: IssueSummary;
  agent: NamedAgent | undefined;
  isBusy: boolean;
  edit: (input: ChangeIssueInput) => void;
}) {
  const { workspace } = useShell();
  const today = useToday();
  const { number, title, status, dueOn, assignee } = issue;
  const isUnfinished = isOpen(status);
  return (
    <li
      aria-busy={isBusy}
      className={cn(
        "flex min-h-11 flex-wrap items-center gap-x-3 py-1.5 pr-2 pl-4",
        isBusy && "opacity-50",
      )}
    >
      <Checkbox
        aria-label={isUnfinished ? `Finish ${title}` : `Open ${title} again`}
        checked={!isUnfinished}
        disabled={isBusy}
        onCheckedChange={() => {
          edit({ property: "status", from: status, to: isUnfinished ? "done" : "todo" });
        }}
      />
      <TextLink
        to={issuePath(workspace.id, number, isUnfinished ? followUpsAddress : {})}
        title={title}
        className="flex min-w-0 flex-1 items-center gap-3"
      >
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {issueKey(workspace.issuePrefix, number)}
        </span>
        <span className={cn("truncate", !isUnfinished && "text-muted-foreground")}>{title}</span>
      </TextLink>
      <span className="flex min-w-0 items-center gap-1 @max-lg:w-full @max-lg:pl-4">
        <span className={cn("flex min-w-0 @lg:w-32", isLate(issue, today) && "text-destructive")}>
          <DuePicker
            isPlain
            value={dueOn}
            onChange={(to, from) => {
              edit({ property: "due", from, to });
            }}
          />
        </span>
        {agent ? (
          <span title={agent.name}>
            <AgentFace face={agent.face} />
            <span className="sr-only">Agent {agent.name}</span>
          </span>
        ) : null}
        <span className="flex min-w-0 @lg:w-36">
          <AssigneePicker
            isPlain
            value={assignee?.userId ?? null}
            former={assignee}
            onChange={(to, from) => {
              edit({ property: "assignee", from, to });
            }}
          />
        </span>
      </span>
    </li>
  );
}

/** A title, a day and Enter. It belongs to whoever adds it, unless they choose someone else. */
function NewFollowUp({ dealId }: { dealId: string }) {
  const { me } = useShell();
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [assigneeId, setAssigneeId] = useState<string | null>(me.user.id);
  const titleBox = useRef<HTMLInputElement>(null);
  const { send, isPending, problem } = useIssueForm({
    action: "Add",
    onCreated: () => {
      setTitle("");
      setDueOn("");
      // For the next one, unless they do something else on this page by now. Safari gives the focus
      // to nothing when someone clicks a button.
      const { activeElement, body } = document;
      if (activeElement === body || titleBox.current?.form?.contains(activeElement)) {
        titleBox.current?.focus();
      }
    },
  });
  const wrong = problem.title ?? problem.form;
  return (
    <form
      noValidate
      aria-label="New follow-up"
      className="grid gap-2 border-t p-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isPending) {
          send({
            title,
            body: "",
            status: "todo",
            priority: "none",
            assigneeId,
            dueOn: dueOn || null,
            parent: null,
            labelIds: [],
            assignment: null,
            dealId,
            companyId: null,
          });
        }
      }}
    >
      <LeaveGuard draft={useFormDraft(title !== "", title, isPending)} />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={titleBox}
          aria-label="What to do next"
          aria-invalid={problem.title !== undefined}
          placeholder="What to do next"
          className="min-w-40 flex-1 @max-lg:basis-full"
          value={title}
          readOnly={isPending}
          autoComplete="off"
          onChange={({ target }) => {
            setTitle(target.value);
          }}
        />
        <Input
          type="date"
          aria-label="Due day"
          className="w-auto"
          value={dueOn}
          readOnly={isPending}
          min="0001-01-01"
          max="9999-12-31"
          onChange={({ target }) => {
            setDueOn(target.value);
          }}
        />
        <AssigneePicker isPlain value={assigneeId} onChange={setAssigneeId} />
        <PendingButton icon={Plus} type="submit" size="sm" pending={isPending}>
          Add
        </PendingButton>
      </div>
      {wrong ? <ErrorText>{wrong}</ErrorText> : null}
    </form>
  );
}

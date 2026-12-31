import { byId, givenCustomerOf, issueKey } from "@company/shared";
import type { CreateIssueInput, Issue, Label as IssueLabel, ProjectChoice } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CustomerPicker, useCustomer } from "@/features/customers/parts/company-picker";
import { DealPicker, useDeal } from "@/features/deals/parts/deal-picker";
import type { IssueStart } from "@/features/issues/model/start";
import { DuePicker, PriorityPicker, StatusPicker } from "@/features/issues/parts/pickers";
import { useIssueForm } from "@/features/issues/parts/use-issue-form";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { AssigneePicker } from "@/features/people/parts/person-picker";
import { MilestonePicker, ProjectPicker } from "@/features/projects/parts/place-pickers";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { formDraft } from "@/lib/leaving";

interface Props {
  start: IssueStart;
  labels: Array<IssueLabel>;
  projects: Array<ProjectChoice>;
  /** Whether it has to belong to a deal. */
  isFollowUp?: boolean;
  /** Where the new issue opens. */
  pathOf: (made: Issue) => string;
  /** Stands above the form. */
  notice?: ReactNode;
  /** Tells whether someone wrote something that is not created. */
  onDraft?: (isUnsaved: boolean) => void;
  onClose: () => void;
}

export function NewIssueDialog({ notice, ...form }: Props) {
  const { start, isFollowUp = false, onClose } = form;
  const { workspace } = useShell();
  return (
    <FormDialog onClose={onClose} className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {start.parent === null
            ? isFollowUp
              ? "New follow-up"
              : "New issue"
            : `New sub-issue of ${issueKey(workspace.issuePrefix, start.parent)}`}
        </DialogTitle>
        <DialogDescription className="sr-only">
          It gets the next number. Everyone in this workspace sees it.
        </DialogDescription>
      </DialogHeader>
      {notice}
      <NewIssueForm {...form} />
    </FormDialog>
  );
}

const empty = { title: "", body: "" };

function NewIssueForm({
  start,
  labels,
  projects,
  isFollowUp = false,
  pathOf,
  onDraft,
  onClose,
}: Omit<Props, "notice">) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [text, setText] = useState(empty);
  const [chosen, setChosen] = useState<Omit<CreateIssueInput, "id" | "title" | "body">>(start);
  // Someone can delete a label while this is open.
  const labelIds = chosen.labelIds.filter((label) => labels.some((known) => known.id === label));
  // Someone can leave as well.
  const { data: people } = useQuery({ ...peopleQuery(workspace.id), refetchInterval: 5000 });
  const hasLeft =
    chosen.assigneeId !== null &&
    people?.members.every(({ userId }) => userId !== chosen.assigneeId) === true;
  const assigneeId = hasLeft ? null : chosen.assigneeId;
  // And someone can move a project to Trash, or delete a milestone.
  const project = projects.find(({ id: known }) => known === chosen.assignment?.projectId);
  const milestone = project?.milestones.find(
    ({ id: known }) => known === chosen.assignment?.milestoneId,
  );
  const assignment = project ? { projectId: project.id, milestoneId: milestone?.id ?? null } : null;
  const own = useCustomer(chosen.companyId);
  const { deal, isGone: isDealGone } = useDeal(chosen.dealId);
  const dealId = isDealGone ? null : chosen.dealId;
  const given = givenCustomerOf(
    { assignment, dealId },
    { projects: byId(projects), deals: byId(deal ? [deal] : []) },
  );
  const { company: givenCompany } = useCustomer(given?.companyId ?? null);
  const companyId = own.isGone ? null : chosen.companyId;
  const lost = [
    hasLeft
      ? "The assignee has left the workspace. Choose someone else, or create the issue without one."
      : "",
    chosen.assignment && !project
      ? "Someone moved the project to Trash. Choose another one, or create the issue without a project."
      : chosen.assignment?.milestoneId && !milestone
        ? "Someone deleted the milestone. Choose another one, or create the issue without a milestone."
        : "",
    isDealGone
      ? "Someone moved the deal to Trash. Choose another one, or create the issue without a deal."
      : "",
    own.isGone && given === null
      ? "Someone moved the customer to Trash. Choose another one, or create the issue without a customer."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const [isAnother, setIsAnother] = useState(false);
  const action = isFollowUp ? "Create follow-up" : "Create issue";
  const titleBox = useRef<HTMLInputElement>(null);
  const switchId = useId();
  const [draft] = useState(() => formDraft(onDraft));
  useEffect(() => {
    draft.set(Boolean(text.title || text.body), [text.title, text.body].join("\n\n"));
  }, [draft, text]);
  useEffect(
    () => () => {
      draft.set(false);
    },
    [draft],
  );
  const create = useIssueForm(action, (made) => {
    const path = pathOf(made);
    toast.success(`${issueKey(workspace.issuePrefix, made.number)} created`, {
      action: {
        label: "Open",
        onClick: () => void navigate(path),
      },
    });
    setText(empty);
    draft.set(false);
    if (isAnother) {
      titleBox.current?.focus();
    } else {
      onClose();
    }
  });
  const { problem } = create;
  useEffect(() => {
    draft.setSaving(create.isPending);
  }, [draft, create.isPending]);

  const submit = () => {
    if (isFollowUp && dealId === null) {
      create.setProblem({ form: "Choose the deal that this follows up." });
      return;
    }
    const known = { assigneeId, labelIds, assignment, dealId, companyId };
    const isSent = create.send({
      ...text,
      ...chosen,
      ...known,
      companyId: given === null ? companyId : null,
    });
    // Whoever creates it has read what is lost.
    if (isSent) {
      setChosen({ ...chosen, ...known });
    }
  };

  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!create.isPending) {
          submit();
        }
      }}
    >
      <LeaveGuard draft={draft} />
      <FormField label="Title" error={problem.title}>
        {(control) => (
          <Input
            {...control}
            ref={titleBox}
            value={text.title}
            readOnly={create.isPending}
            autoComplete="off"
            onChange={({ target }) => {
              setText({ ...text, title: target.value });
            }}
          />
        )}
      </FormField>
      <FormField label="Description" hint="You can format it with Markdown.">
        {(control) => (
          <Textarea
            {...control}
            value={text.body}
            readOnly={create.isPending}
            className="max-h-96 min-h-32"
            onChange={({ target }) => {
              setText({ ...text, body: target.value });
            }}
          />
        )}
      </FormField>
      <fieldset disabled={create.isPending} className="flex min-w-0 flex-wrap gap-2">
        <StatusPicker
          value={chosen.status}
          onChange={(status) => {
            setChosen({ ...chosen, status });
          }}
        />
        <PriorityPicker
          value={chosen.priority}
          onChange={(priority) => {
            setChosen({ ...chosen, priority });
          }}
        />
        <AssigneePicker
          value={assigneeId}
          onChange={(assigneeId) => {
            setChosen({ ...chosen, assigneeId });
          }}
        />
        <DuePicker
          value={chosen.dueOn}
          onChange={(dueOn) => {
            setChosen({ ...chosen, dueOn });
          }}
        />
        <LabelPicker
          labels={labels}
          value={labelIds}
          onChange={(next) => {
            setChosen({ ...chosen, labelIds: next });
          }}
        />
        <ProjectPicker
          projects={projects}
          value={assignment}
          onChange={(next) => {
            setChosen({ ...chosen, assignment: next });
          }}
        />
        {assignment ? (
          <MilestonePicker
            projects={projects}
            value={assignment}
            onChange={(next) => {
              setChosen({ ...chosen, assignment: next });
            }}
          />
        ) : null}
        <DealPicker
          value={dealId}
          companyId={given?.companyId ?? companyId}
          onChange={(next) => {
            setChosen({ ...chosen, dealId: next });
          }}
        />
        {given ? (
          <span
            title={`The customer of its ${given.by}`}
            className="flex h-7 min-w-0 items-center gap-1.5 px-2.5 text-sm text-muted-foreground"
          >
            <Building2 aria-hidden className="size-4 shrink-0" />
            <span className="truncate">{givenCompany?.name}</span>
          </span>
        ) : (
          <CustomerPicker
            value={companyId}
            onChange={(next) => {
              setChosen({ ...chosen, companyId: next });
            }}
          />
        )}
      </fieldset>
      {lost ? <ErrorText>{lost}</ErrorText> : null}
      {problem.form ? <ErrorText>{problem.form}</ErrorText> : null}
      <DialogFooter>
        <div className="flex flex-1 items-center gap-2">
          <Switch
            id={switchId}
            checked={isAnother}
            disabled={create.isPending}
            onCheckedChange={setIsAnother}
          />
          <Label htmlFor={switchId}>Create another</Label>
        </div>
        <PendingButton icon={Plus} type="submit" pending={create.isPending}>
          {action}
        </PendingButton>
      </DialogFooter>
    </form>
  );
}

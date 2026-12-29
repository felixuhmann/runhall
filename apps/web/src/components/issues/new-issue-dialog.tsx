import {
  byId,
  createIssueInput,
  endpoints,
  givenCustomerOf,
  isSameAssignment,
  issueKey,
} from "@company/shared";
import type { CreateIssueInput, Issue, Label as IssueLabel, ProjectChoice } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { FormDialog } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { LabelPicker } from "@/components/issues/labels";
import {
  AssigneePicker,
  DuePicker,
  MilestonePicker,
  PriorityPicker,
  ProjectPicker,
  StatusPicker,
} from "@/components/issues/pickers";
import { LeaveGuard } from "@/components/leave-guard";
import { CustomerPicker, useCustomer } from "@/components/sales/pickers";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { call, codeOf } from "@/lib/api";
import type { IssueStart } from "@/lib/issues";
import { formDraft } from "@/lib/leaving";
import { explain } from "@/lib/messages";
import { peopleQuery, useChange } from "@/lib/queries";
import { useShell } from "@/hooks/use-shell";

interface Props {
  start: IssueStart;
  labels: Array<IssueLabel>;
  projects: Array<ProjectChoice>;
  /** Where the new issue opens. */
  pathOf: (made: Issue) => string;
  /** Stands above the form. */
  notice?: ReactNode;
  /** Tells whether someone wrote something that is not created. */
  onDraft?: (isUnsaved: boolean) => void;
  onClose: () => void;
}

export function NewIssueDialog({ notice, ...form }: Props) {
  const { start, onClose } = form;
  const { workspace } = useShell();
  return (
    <FormDialog onClose={onClose} className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {start.parent === null
            ? "New issue"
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

/** Whether an earlier try, whose answer got lost, already made the issue as it is asked for now. */
const isAsSent = (made: Issue, sent: CreateIssueInput) =>
  made.title === sent.title &&
  made.body === sent.body &&
  made.status === sent.status &&
  made.priority === sent.priority &&
  (made.assignee?.userId ?? null) === sent.assigneeId &&
  made.dueOn === sent.dueOn &&
  made.parent === sent.parent &&
  made.companyId === sent.companyId &&
  isSameAssignment(made.assignment, sent.assignment) &&
  made.labelIds.length === sent.labelIds.length &&
  made.labelIds.every((id) => sent.labelIds.includes(id));

function NewIssueForm({
  start,
  labels,
  projects,
  pathOf,
  onDraft,
  onClose,
}: Omit<Props, "notice">) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  // The same for every try, so that sending again after a lost answer makes one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [text, setText] = useState(empty);
  const [chosen, setChosen] = useState<Omit<CreateIssueInput, "id" | "title" | "body">>({
    ...start,
    dueOn: null,
  });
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
  const given = givenCustomerOf({ assignment }, byId(projects));
  const ofProject = useCustomer(given);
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
    own.isGone && given === null
      ? "Someone moved the customer to Trash. Choose another one, or create the issue without a customer."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const [isAnother, setIsAnother] = useState(false);
  const [problem, setProblem] = useState<{ title?: string; form?: string }>({});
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
  const create = useChange(workspace.id, (input: CreateIssueInput) =>
    call(endpoints.createIssue, { workspaceId: workspace.id }, input),
  );
  useEffect(() => {
    draft.setSaving(create.isPending);
  }, [draft, create.isPending]);

  const finish = (made: Issue, sent: CreateIssueInput) => {
    const key = issueKey(workspace.issuePrefix, made.number);
    setId(crypto.randomUUID());
    if (!isAsSent(made, sent)) {
      setProblem({
        form: `An earlier try already created ${key}, before you changed this. Create issue adds this one too.`,
      });
      return;
    }
    const path = pathOf(made);
    toast.success(`${key} created`, {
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
  };
  const submit = () => {
    const known = { assigneeId, labelIds, assignment, companyId };
    const input = createIssueInput.safeParse({
      id,
      ...text,
      ...chosen,
      ...known,
      companyId: given === null ? companyId : null,
    });
    if (!input.success) {
      const [issue] = input.error.issues;
      setProblem(
        issue?.path[0] === "title" ? { title: issue.message } : { form: issue?.message ?? "" },
      );
      return;
    }
    setProblem({});
    // Whoever creates it has read what is lost.
    setChosen({ ...chosen, ...known });
    create.mutate(input.data, {
      onSuccess: finish,
      onError: (error) => {
        if (codeOf(error) === "already_created") {
          setId(crypto.randomUUID());
          setProblem({
            form: "An earlier try already created this issue, and it is in Trash now. Create issue adds it again.",
          });
        } else {
          setProblem({ form: explain(error) });
        }
      },
    });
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
        {given !== null ? (
          <span
            title="The customer of its project"
            className="flex h-7 min-w-0 items-center gap-1.5 px-2.5 text-sm text-muted-foreground"
          >
            <Building2 aria-hidden className="size-4 shrink-0" />
            <span className="truncate">{ofProject.company?.name}</span>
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
          Create issue
        </PendingButton>
      </DialogFooter>
    </form>
  );
}

import { issueKey } from "@company/shared";
import type { Issue, Label as IssueLabel, ProjectChoice } from "@company/shared";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { CreateForm } from "@/components/common/create-form";
import { ErrorText } from "@/components/common/feedback";
import { FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { TextField } from "@/components/common/text-field";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { IssueChoices } from "@/features/issues/components/issue-choices";
import { useNewIssue } from "@/features/issues/hooks/use-new-issue";
import type { IssueStart } from "@/features/issues/model/start";
import { useShell } from "@/hooks/use-shell";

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
  onClose: () => void;
}

export function NewIssueDialog({ notice, ...form }: Props) {
  const { start, isFollowUp = false, onClose } = form;
  const { workspace } = useShell();
  const kind = isFollowUp ? "New follow-up" : "New issue";
  return (
    <FormDialog onClose={onClose} className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {start.parent === null
            ? kind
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

function NewIssueForm({
  start,
  labels,
  projects,
  isFollowUp = false,
  pathOf,
  onClose,
}: Omit<Props, "notice">) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isAnother, setIsAnother] = useState(false);
  const titleBox = useRef<HTMLInputElement>(null);
  const switchId = useId();
  const { text, setText, values, choose, given, lost, create, draft, submit } = useNewIssue({
    start,
    labels,
    projects,
    isFollowUp,
    onCreated: (made) => {
      const path = pathOf(made);
      toast.success(`${issueKey(workspace.issuePrefix, made.number)} created`, {
        action: {
          label: "Open",
          onClick: () => void navigate(path),
        },
      });
      if (isAnother) {
        titleBox.current?.focus();
      } else {
        onClose();
      }
    },
  });
  const { problem, isPending } = create;
  return (
    <CreateForm
      create={create}
      draft={draft}
      aside={
        <div className="flex flex-1 items-center gap-2">
          <Switch
            id={switchId}
            checked={isAnother}
            disabled={isPending}
            onCheckedChange={setIsAnother}
          />
          <Label htmlFor={switchId}>Create another</Label>
        </div>
      }
      onSubmit={submit}
    >
      <TextField
        label="Title"
        error={problem.title}
        ref={titleBox}
        value={text.title}
        readOnly={isPending}
        onText={(title) => {
          setText({ ...text, title });
        }}
      />
      <FormField label="Description" hint="You can format it with Markdown.">
        {(control) => (
          <Textarea
            {...control}
            value={text.body}
            readOnly={isPending}
            className="max-h-96 min-h-32"
            onChange={({ target }) => {
              setText({ ...text, body: target.value });
            }}
          />
        )}
      </FormField>
      <IssueChoices
        values={values}
        given={given}
        labels={labels}
        projects={projects}
        isDisabled={isPending}
        onChoose={choose}
      />
      {lost ? <ErrorText>{lost}</ErrorText> : null}
    </CreateForm>
  );
}

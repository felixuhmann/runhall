import { createProjectInput, endpoints } from "@company/shared";
import type { CreateProjectInput, Objective, Project, ProjectKind } from "@company/shared";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { DayPicker } from "@/components/issues/pickers";
import { LeadPicker, ProjectStatusPicker } from "@/components/projects/pickers";
import { LeaveGuard } from "@/components/leave-guard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api";
import { askToClose } from "@/lib/leaving";
import { explain } from "@/lib/messages";
import { projectPath } from "@/lib/projects";
import { useChange } from "@/lib/queries";

interface New {
  kind: ProjectKind;
  onClose: () => void;
}

export function NewProjectDialog({ kind, onClose }: New) {
  return (
    <Dialog
      open
      onOpenChange={() => {
        askToClose(onClose);
      }}
    >
      <DialogContent className="max-h-svh overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New {kind}</DialogTitle>
          <DialogDescription>Everyone can see the {kind} and its new home page.</DialogDescription>
        </DialogHeader>
        <NewProjectForm kind={kind} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

/** Whether an earlier try, whose answer got lost, already made the project as it is asked for now. */
const isAsSent = (made: Project | Objective, sent: CreateProjectInput) =>
  made.name === sent.name &&
  made.summary === sent.summary &&
  (made.lead?.userId ?? null) === sent.leadId &&
  made.status === sent.status &&
  made.startOn === sent.startOn &&
  made.targetOn === sent.targetOn;

function NewProjectForm({ kind, onClose }: New) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  // The same for every try, so that sending again after a lost answer makes one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [text, setText] = useState({ name: "", summary: "" });
  const [chosen, setChosen] = useState<Omit<CreateProjectInput, "id" | "name" | "summary">>({
    leadId: me.user.id,
    status: kind === "project" ? "backlog" : "in_progress",
    startOn: null,
    targetOn: null,
  });
  const [problem, setProblem] = useState<{ name?: string; summary?: string; form?: string }>({});
  const draft = useFormDraft(
    Boolean(text.name || text.summary),
    [text.name, text.summary].join("\n\n"),
  );
  const create = useChange(
    workspace.id,
    (input: CreateProjectInput): Promise<Project | Objective> =>
      kind === "project"
        ? call(endpoints.createProject, { workspaceId: workspace.id }, input)
        : call(endpoints.createObjective, { workspaceId: workspace.id }, input),
  );
  const submit = () => {
    const { data, error } = createProjectInput.safeParse({
      id,
      ...chosen,
      name: text.name,
      summary: text.summary.trim() || null,
    });
    if (error) {
      const [issue] = error.issues;
      const field = issue?.path[0];
      setProblem({
        [field === "name" || field === "summary" ? field : "form"]: issue?.message,
      });
      return;
    }
    setProblem({});
    create.mutate(data, {
      onSuccess: (made) => {
        if (!isAsSent(made, data)) {
          setId(crypto.randomUUID());
          setProblem({
            form: `An earlier try already created ${made.name}, before you changed this. Create ${kind} adds this one too.`,
          });
          return;
        }
        draft.set(false);
        onClose();
        toast.success(`${made.name} created`);
        void navigate(projectPath(workspace.id, made));
      },
      onError: (failure) => {
        if (codeOf(failure) === "already_created") {
          setId(crypto.randomUUID());
          setProblem({
            form: `An earlier try already created this ${kind}, and it is in Trash now. Create ${kind} adds it again.`,
          });
        } else {
          setProblem({ form: explain(failure) });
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
      <FormField label="Name" error={problem.name}>
        {(control) => (
          <Input
            {...control}
            value={text.name}
            readOnly={create.isPending}
            autoComplete="off"
            onChange={({ target }) => {
              setText({ ...text, name: target.value });
            }}
          />
        )}
      </FormField>
      <FormField
        label="Summary"
        hint="Optional. One line about what it is for."
        error={problem.summary}
      >
        {(control) => (
          <Input
            {...control}
            value={text.summary}
            readOnly={create.isPending}
            autoComplete="off"
            onChange={({ target }) => {
              setText({ ...text, summary: target.value });
            }}
          />
        )}
      </FormField>
      <fieldset disabled={create.isPending} className="flex min-w-0 flex-wrap gap-2">
        <ProjectStatusPicker
          kind={kind}
          value={chosen.status}
          onChange={(status) => {
            setChosen({ ...chosen, status });
          }}
        />
        <LeadPicker
          kind={kind}
          value={chosen.leadId}
          onChange={(leadId) => {
            setChosen({ ...chosen, leadId });
          }}
        />
        <DayPicker
          label="Start"
          value={chosen.startOn}
          onChange={(startOn) => {
            setChosen({ ...chosen, startOn });
          }}
        />
        <DayPicker
          label="Target"
          value={chosen.targetOn}
          onChange={(targetOn) => {
            setChosen({ ...chosen, targetOn });
          }}
        />
      </fieldset>
      {problem.form ? <ErrorText>{problem.form}</ErrorText> : null}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            askToClose(onClose);
          }}
        >
          Cancel
        </Button>
        <PendingButton icon={Plus} type="submit" pending={create.isPending}>
          Create {kind}
        </PendingButton>
      </DialogFooter>
    </form>
  );
}

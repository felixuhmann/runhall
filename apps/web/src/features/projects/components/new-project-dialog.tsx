import { createObjectiveInput, createProjectInput, endpoints } from "@company/shared";
import type { CreateProjectInput, Objective, Project, ProjectKind } from "@company/shared";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DayPicker } from "@/components/common/picker";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CustomerPicker, useCustomer } from "@/features/customers/parts/pickers";
import { projectPath } from "@/features/projects/model/projects";
import { LeadPicker, ProjectStatusPicker } from "@/features/projects/parts/pickers";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

interface New {
  kind: ProjectKind;
  /** The customer that a project starts with. */
  companyId?: string;
  onClose: () => void;
}

export function NewProjectDialog({ kind, companyId, onClose }: New) {
  return (
    <FormDialog onClose={onClose} className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>New {kind}</DialogTitle>
        <DialogDescription>Everyone can see the {kind} and its new home page.</DialogDescription>
      </DialogHeader>
      <NewProjectForm kind={kind} {...(companyId ? { companyId } : null)} onClose={onClose} />
    </FormDialog>
  );
}

/** Whether an earlier try, whose answer got lost, already made the project as it is asked for now. */
const isAsSent = (made: Project | Objective, sent: CreateProjectInput) =>
  made.name === sent.name &&
  made.summary === sent.summary &&
  (made.lead?.userId ?? null) === sent.leadId &&
  made.status === sent.status &&
  made.startOn === sent.startOn &&
  made.targetOn === sent.targetOn &&
  (made.kind === "objective" || (made.company?.id ?? null) === sent.companyId);

function NewProjectForm({ kind, companyId, onClose }: New) {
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
    companyId: companyId ?? null,
  });
  const customer = useCustomer(chosen.companyId);
  const [problem, setProblem] = useState<{ name?: string; summary?: string; form?: string }>({});
  const create = useChange(
    workspace.id,
    (input: CreateProjectInput): Promise<Project | Objective> =>
      kind === "project"
        ? call(endpoints.createProject, { workspaceId: workspace.id }, input)
        : call(
            endpoints.createObjective,
            { workspaceId: workspace.id },
            createObjectiveInput.parse(input),
          ),
  );
  const draft = useFormDraft(
    Boolean(text.name || text.summary),
    [text.name, text.summary].join("\n\n"),
    create.isPending,
  );
  const submit = () => {
    const { data, error } = createProjectInput.safeParse({
      id,
      ...chosen,
      companyId: customer.isGone ? null : chosen.companyId,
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
        {kind === "project" ? (
          <CustomerPicker
            value={customer.isGone ? null : chosen.companyId}
            onChange={(next) => {
              setChosen({ ...chosen, companyId: next });
            }}
          />
        ) : null}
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
      {customer.isGone ? (
        <ErrorText>
          Someone moved the customer to Trash. Choose another one, or create the project without a
          customer.
        </ErrorText>
      ) : null}
      {problem.form ? <ErrorText>{problem.form}</ErrorText> : null}
      <DialogFooter>
        <CancelButton isSaving={create.isPending} />
        <PendingButton icon={Plus} type="submit" pending={create.isPending}>
          Create {kind}
        </PendingButton>
      </DialogFooter>
    </form>
  );
}

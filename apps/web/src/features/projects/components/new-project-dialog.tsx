import { createProjectInput } from "@company/shared";
import type { CreateProjectInput, Objective, Project, ProjectKind } from "@company/shared";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { CreateForm } from "@/components/common/create-form";
import { ErrorText } from "@/components/common/feedback";
import { FormDialog } from "@/components/common/form-dialog";
import { DayPicker } from "@/components/common/picker";
import { TextField } from "@/components/common/text-field";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerPicker, useCustomer } from "@/features/customers/parts/company-picker";
import { useCreateProject } from "@/features/projects/api/mutations";
import { projectPath } from "@/features/projects/model/address";
import { LeadPicker, ProjectStatusPicker } from "@/features/projects/parts/pickers";
import { useCreateForm } from "@/hooks/use-create";
import { useShell } from "@/hooks/use-shell";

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

type Choices = Omit<CreateProjectInput, "id" | "name" | "summary">;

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
  const [text, setText] = useState({ name: "", summary: "" });
  const [chosen, setChosen] = useState<Choices>({
    leadId: me.user.id,
    status: kind === "project" ? "backlog" : "in_progress",
    startOn: null,
    targetOn: null,
    companyId: companyId ?? null,
  });
  const customer = useCustomer(chosen.companyId);
  const create = useCreateForm({
    text,
    mutation: useCreateProject(workspace.id, kind),
    schema: createProjectInput,
    what: kind,
    fieldOf: (key) => (key === "name" || key === "summary" ? key : undefined),
    nameOf: ({ name }) => name,
    isAsSent,
    onMade: (made) => {
      onClose();
      toast.success(`${made.name} created`);
      void navigate(projectPath(workspace.id, made));
    },
  });
  const { problem } = create;
  return (
    <CreateForm
      create={create}
      onSubmit={() => {
        create.send({
          ...chosen,
          companyId: customer.isGone ? null : chosen.companyId,
          name: text.name,
          summary: text.summary.trim() || null,
        });
      }}
    >
      <TextField
        label="Name"
        error={problem.name}
        value={text.name}
        readOnly={create.isPending}
        onText={(typed) => {
          setText({ ...text, name: typed });
        }}
      />
      <TextField
        label="Summary"
        hint="Optional. One line about what it is for."
        error={problem.summary}
        value={text.summary}
        readOnly={create.isPending}
        onText={(typed) => {
          setText({ ...text, summary: typed });
        }}
      />
      <ProjectChoices
        kind={kind}
        chosen={{ ...chosen, companyId: customer.isGone ? null : chosen.companyId }}
        isLocked={create.isPending}
        onChoose={(next) => {
          setChosen({ ...chosen, ...next });
        }}
      />
      {customer.isGone ? (
        <ErrorText>
          Someone moved the customer to Trash. Choose another one, or create the project without a
          customer.
        </ErrorText>
      ) : null}
    </CreateForm>
  );
}

const ProjectChoices = ({
  kind,
  chosen,
  isLocked,
  onChoose,
}: {
  kind: ProjectKind;
  chosen: Choices;
  isLocked: boolean;
  onChoose: (next: Partial<Choices>) => void;
}) => (
  <fieldset disabled={isLocked} className="flex min-w-0 flex-wrap gap-2">
    <ProjectStatusPicker
      kind={kind}
      value={chosen.status}
      onChange={(status) => {
        onChoose({ status });
      }}
    />
    <LeadPicker
      kind={kind}
      value={chosen.leadId}
      onChange={(leadId) => {
        onChoose({ leadId });
      }}
    />
    {kind === "project" ? (
      <CustomerPicker
        value={chosen.companyId}
        onChange={(companyId) => {
          onChoose({ companyId });
        }}
      />
    ) : null}
    <DayPicker
      label="Start"
      value={chosen.startOn}
      onChange={(startOn) => {
        onChoose({ startOn });
      }}
    />
    <DayPicker
      label="Target"
      value={chosen.targetOn}
      onChange={(targetOn) => {
        onChoose({ targetOn });
      }}
    />
  </fieldset>
);

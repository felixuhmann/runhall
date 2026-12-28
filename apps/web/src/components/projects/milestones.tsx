import { endpoints, milestoneInput } from "@company/shared";
import type { Milestone, MilestoneInput, Project } from "@company/shared";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { ProjectProgress } from "@/components/projects/project-progress";
import { ProjectStatusIcon } from "@/components/projects/project-status";
import { RowMenu } from "@/components/row-menu";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useProjectEdit } from "@/hooks/use-project-edit";
import type { ProjectEdit } from "@/hooks/use-project-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { formatDay } from "@/lib/issues";
import { countOf, milestoneStatus } from "@/lib/projects";
import { useChange } from "@/lib/queries";

/** What someone saw when they opened the dialog of a milestone, or null for a new one. */
interface Open {
  id: string;
  seen: MilestoneInput | null;
}
const valuesOf = ({ name, dueOn }: MilestoneInput): MilestoneInput => ({ name, dueOn });

/** How far the project is, as a whole and for each milestone. */
export function ProjectMilestones({ project }: { project: Project }) {
  const { progress, milestones, milestoneDetails } = project;
  const [open, setOpen] = useState<Open | null>(null);
  const [deleting, setDeleting] = useState<(Open & { name: string }) | null>(null);
  const edit = useProjectEdit(project);
  const current = milestoneDetails.find(({ id }) => id === open?.id);
  return (
    <section aria-label="Progress" className="mt-6 grid content-start gap-3 text-sm">
      <h2 className="text-muted-foreground tabular-nums">
        Progress · {countOf(progress, "issue")}
        {milestones.of > 0 ? ` · ${countOf(milestones, "milestone")}` : null}
      </h2>
      <ProjectProgress label="Whole project" progress={progress} />
      {milestoneDetails.length > 0 ? (
        <ul aria-label="Milestones" className="grid gap-3">
          {milestoneDetails.map((milestone) => (
            <MilestoneRow
              key={milestone.id}
              milestone={milestone}
              onEdit={() => {
                setOpen({ id: milestone.id, seen: valuesOf(milestone) });
              }}
              onDelete={() => {
                setDeleting({
                  id: milestone.id,
                  seen: valuesOf(milestone),
                  name: milestone.name,
                });
              }}
            />
          ))}
        </ul>
      ) : null}
      <div>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5"
          onClick={() => {
            setOpen({ id: crypto.randomUUID(), seen: null });
          }}
        >
          <Plus aria-hidden data-icon="inline-start" />
          Add milestone
        </Button>
      </div>
      {open ? (
        <MilestoneDialog
          key={open.id}
          // After a refusal the person has read what it is now.
          open={edit.refusal ? { ...open, seen: current ? valuesOf(current) : null } : open}
          edit={edit}
          onClose={() => {
            edit.forget();
            setOpen(null);
          }}
        />
      ) : null}
      {deleting ? (
        <DeleteMilestone
          project={project}
          milestone={deleting}
          onClose={() => {
            setDeleting(null);
          }}
        />
      ) : null}
    </section>
  );
}

function MilestoneRow({
  milestone,
  onEdit,
  onDelete,
}: {
  milestone: Milestone;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { name, dueOn, progress } = milestone;
  return (
    <li className="grid gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <ProjectStatusIcon status={milestoneStatus(milestone)} />
        <span title={name} className="min-w-0 flex-1 truncate">
          {name}
        </span>
        <RowMenu name={name}>
          <DropdownMenuItem onClick={onEdit}>
            <Pencil />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <Trash2 />
            Delete
          </DropdownMenuItem>
        </RowMenu>
      </div>
      <ProjectProgress label={name} progress={progress} />
      <p className="text-xs text-muted-foreground tabular-nums">
        <time dateTime={dueOn}>{formatDay(dueOn)}</time> · {countOf(progress, "issue")}
      </p>
    </li>
  );
}

function DeleteMilestone({
  project,
  milestone: { id, seen, name },
  onClose,
}: {
  project: Project;
  milestone: Open & { name: string };
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const remove = useChange(workspace.id, () =>
    call(
      endpoints.changeProject,
      { workspaceId: workspace.id, projectId: project.id },
      { property: "milestone", id, from: seen, to: null },
    ),
  );
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={Trash2}
      title={`Delete the milestone ${name}?`}
      body="Its issues stay in the project, without a milestone."
      action="Delete milestone"
      mutation={remove}
      onDone={onClose}
    />
  );
}

function MilestoneDialog({
  open: { id, seen },
  edit: { send, isPending, refusal },
  onClose,
}: {
  open: Open;
  edit: ProjectEdit;
  onClose: () => void;
}) {
  const [isNew] = useState(seen === null);
  const [values, setValues] = useState<MilestoneInput>(seen ?? { name: "", dueOn: "" });
  const [problems, setProblems] = useState<Partial<MilestoneInput>>({});
  const submit = async () => {
    const { data, error } = milestoneInput.safeParse(values);
    const say = (field: keyof MilestoneInput) =>
      error?.issues.find(({ path }) => path[0] === field)?.message;
    const [name, dueOn] = [say("name"), say("dueOn") && "Choose a day."];
    setProblems({ ...(name && { name }), ...(dueOn && { dueOn }) });
    if (data && (await send({ property: "milestone", id, from: seen, to: data }))) {
      onClose();
    }
  };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isNew ? "New milestone" : "Edit milestone"}</DialogTitle>
          <DialogDescription>
            It is complete when it has issues and none of them is open.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!isPending) {
              void submit();
            }
          }}
        >
          <FormField label="Name" error={problems.name}>
            {(control) => (
              <Input
                {...control}
                value={values.name}
                readOnly={isPending}
                autoComplete="off"
                onChange={({ target }) => {
                  setValues({ ...values, name: target.value });
                }}
              />
            )}
          </FormField>
          <FormField label="Day" error={problems.dueOn}>
            {(control) => (
              <Input
                {...control}
                type="date"
                min="0001-01-01"
                max="9999-12-31"
                value={values.dueOn}
                readOnly={isPending}
                onChange={({ target }) => {
                  setValues({ ...values, dueOn: target.value });
                }}
              />
            )}
          </FormField>
          {refusal ? <ErrorText>{refusal}</ErrorText> : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <PendingButton icon={isNew ? Plus : Check} type="submit" pending={isPending}>
              {isNew ? "Add milestone" : "Save"}
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

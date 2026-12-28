import { endpoints, milestoneInput } from "@company/shared";
import type { Milestone, MilestoneInput, Project } from "@company/shared";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { LeaveGuard } from "@/components/leave-guard";
import { ProjectProgress } from "@/components/projects/project-progress";
import { ProjectStatusIcon } from "@/components/projects/project-status";
import { RowMenu } from "@/components/row-menu";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useProjectEdit } from "@/hooks/use-project-edit";
import type { ProjectEdit } from "@/hooks/use-project-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { formatDay } from "@/lib/issues";
import { askToClose } from "@/lib/leaving";
import { countOf, milestoneStatus } from "@/lib/projects";
import { projectQuery, useChange } from "@/lib/queries";

/** `start` is what someone saw when they opened the dialog, or null for a new one. */
interface Open<Start = MilestoneInput | null> {
  id: string;
  start: Start;
}
const empty: MilestoneInput = { name: "", dueOn: "" };
const milestoneIn = (project: Project | undefined, wanted: string): MilestoneInput | null => {
  const found = project?.milestoneDetails.find(({ id }) => id === wanted);
  return found ? { name: found.name, dueOn: found.dueOn } : null;
};

/** How far the project is, as a whole and for each milestone. */
export function ProjectMilestones({ project }: { project: Project }) {
  const { progress, milestones, milestoneDetails } = project;
  const [open, setOpen] = useState<Open | null>(null);
  const [deleting, setDeleting] = useState<Open<MilestoneInput> | null>(null);
  const edit = useProjectEdit(project);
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
                setOpen({
                  id: milestone.id,
                  start: { name: milestone.name, dueOn: milestone.dueOn },
                });
              }}
              onDelete={() => {
                setDeleting({
                  id: milestone.id,
                  start: { name: milestone.name, dueOn: milestone.dueOn },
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
            setOpen({ id: crypto.randomUUID(), start: null });
          }}
        >
          <Plus aria-hidden data-icon="inline-start" />
          Add milestone
        </Button>
      </div>
      {open ? (
        <MilestoneDialog
          key={open.id}
          open={open}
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
  milestone: { id, start },
  onClose,
}: {
  project: Project;
  milestone: Open<MilestoneInput>;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const [seen, setSeen] = useState(start);
  const remove = useChange(workspace.id, () =>
    call(
      endpoints.changeProject,
      { workspaceId: workspace.id, projectId: project.id },
      { property: "milestone", id, from: seen, to: null },
    ),
  );
  const tryToRemove = () =>
    remove.mutateAsync().catch((error: unknown) => {
      // The project has loaded again. The next try deletes what the title says now.
      const { queryKey } = projectQuery(workspace.id, project.id);
      setSeen(milestoneIn(client.getQueryData(queryKey), id) ?? seen);
      throw error;
    });
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={Trash2}
      title={`Delete the milestone ${seen.name}?`}
      body={`Its day is ${formatDay(seen.dueOn, true)}. Its issues stay in the project, without a milestone.`}
      action="Delete milestone"
      mutation={{ ...remove, mutateAsync: tryToRemove }}
      onDone={onClose}
    />
  );
}

function MilestoneDialog({
  open: { id, start },
  edit: { send, isPending, refusal },
  onClose,
}: {
  open: Open;
  edit: ProjectEdit;
  onClose: () => void;
}) {
  const isNew = start === null;
  const [seen, setSeen] = useState(start);
  const [values, setValues] = useState(start ?? empty);
  /** What somebody else did to it meanwhile. */
  const [late, setLate] = useState<"changed" | "deleted" | null>(null);
  const [problems, setProblems] = useState<Partial<MilestoneInput>>({});
  const { name: seenName, dueOn: seenDay } = seen ?? empty;
  const draft = useFormDraft(
    values.name !== seenName || values.dueOn !== seenDay,
    [values.name, values.dueOn].join("\n\n"),
  );
  const ask = () => {
    if (!isPending) {
      askToClose(onClose);
    }
  };
  const submit = async () => {
    const { data, error } = milestoneInput.safeParse(values);
    const say = (field: keyof MilestoneInput) =>
      error?.issues.find(({ path }) => path[0] === field)?.message;
    const [name, dueOn] = [say("name"), say("dueOn") && "Choose a day."];
    setProblems({ ...(name && { name }), ...(dueOn && { dueOn }) });
    if (!data) {
      return;
    }
    const answer = await send({ property: "milestone", id, from: seen, to: data });
    if (answer.isSaved) {
      onClose();
      return;
    }
    if (answer.now === null) {
      return;
    }
    const now = milestoneIn(answer.now, id);
    if (now === null) {
      setLate("deleted");
      return;
    }
    // What this person left alone follows the newer one, so that Save does not turn it back.
    setValues({
      name: values.name === seenName ? now.name : values.name,
      dueOn: values.dueOn === seenDay ? now.dueOn : values.dueOn,
    });
    setSeen(now);
    setLate("changed");
  };
  return (
    <Dialog open onOpenChange={ask}>
      <DialogContent className="max-h-svh overflow-y-auto" showCloseButton={!isPending}>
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
            if (!isPending && late !== "deleted") {
              void submit();
            }
          }}
        >
          <LeaveGuard draft={draft} />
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
          {refusal ? (
            <ErrorText>
              {late === "deleted"
                ? "Someone deleted this milestone. Your change was not saved."
                : refusal}
              {late === "changed" ? ` It is now “${seenName}”, ${formatDay(seenDay, true)}.` : null}
            </ErrorText>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isPending} onClick={ask}>
              Cancel
            </Button>
            {late === "deleted" ? null : (
              <PendingButton icon={isNew ? Plus : Check} type="submit" pending={isPending}>
                {isNew ? "Add milestone" : "Save"}
              </PendingButton>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

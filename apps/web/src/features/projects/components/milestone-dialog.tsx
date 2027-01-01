import { Check, Plus } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { TextField } from "@/components/common/text-field";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useMilestoneForm } from "@/features/projects/hooks/use-milestone-form";
import type { ProjectEdit } from "@/features/projects/hooks/use-project-edit";
import type { OpenMilestone } from "@/features/projects/model/milestones";
import { formatDay } from "@/lib/format/time";

export function MilestoneDialog({
  open,
  edit,
  onClose,
}: {
  open: OpenMilestone;
  edit: ProjectEdit;
  onClose: () => void;
}) {
  const { isPending, refusal } = edit;
  const { values, setValues, known, late, problems, draft, submit } = useMilestoneForm(
    open,
    edit,
    onClose,
  );
  const isNew = open.start === null;
  const isDeleted = late === "deleted";
  return (
    <FormDialog onClose={onClose}>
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
          if (!isPending && !isDeleted) {
            void submit();
          }
        }}
      >
        <LeaveGuard draft={draft} />
        <TextField
          label="Name"
          error={problems.name}
          value={values.name}
          readOnly={isPending}
          onText={(name) => {
            setValues({ ...values, name });
          }}
        />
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
            {isDeleted ? "Someone deleted this milestone. Your change was not saved." : refusal}
            {late === "changed"
              ? ` It is now “${known.name}”, ${formatDay(known.dueOn, true)}.`
              : null}
          </ErrorText>
        ) : null}
        <DialogFooter>
          <CancelButton isSaving={isPending} />
          {isDeleted ? null : (
            <PendingButton icon={isNew ? Plus : Check} type="submit" pending={isPending}>
              {isNew ? "Add milestone" : "Save"}
            </PendingButton>
          )}
        </DialogFooter>
      </form>
    </FormDialog>
  );
}

import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton } from "@/components/common/form-dialog";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogFooter } from "@/components/ui/dialog";
import type { FormDraft } from "@/lib/leaving";

/** The form of a dialog that creates something. `create` comes from `useCreateForm`. */
export const CreateForm = ({
  create: { action, isPending, problem, draft },
  aside,
  onSubmit,
  children,
}: {
  create: { action: string; isPending: boolean; problem: { form?: string }; draft: FormDraft };
  /** Stands beside the button in place of Cancel. */
  aside?: ReactNode;
  onSubmit: () => void;
  children: ReactNode;
}) => (
  <form
    noValidate
    className="grid grid-cols-1 gap-6"
    onSubmit={(event) => {
      event.preventDefault();
      if (!isPending) {
        onSubmit();
      }
    }}
  >
    <LeaveGuard draft={draft} />
    {children}
    {problem.form ? <ErrorText>{problem.form}</ErrorText> : null}
    <DialogFooter>
      {aside ?? <CancelButton isSaving={isPending} />}
      <PendingButton icon={Plus} type="submit" pending={isPending}>
        {action}
      </PendingButton>
    </DialogFooter>
  </form>
);

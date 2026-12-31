import { editWorkspaceInput } from "@company/shared";
import type { Workspace } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import type { BaseSyntheticEvent } from "react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { useEditWorkspace } from "@/features/workspace/api/mutations";

/** The form over the settings of a workspace. What someone else saves shows in each field that is not changed here. */
export function useDetailsForm({ id, name, timeZone, issuePrefix }: Workspace) {
  const now = { name, timeZone, issuePrefix };
  /**
   * What the form stands on while a save is on its way. Until its answer is here, nobody can tell a
   * field that was put back from one that nobody touched.
   */
  const [held, setHeld] = useState<typeof now | null>(null);
  const form = useForm({
    resolver: zodResolver(editWorkspaceInput),
    values: held ?? now,
    resetOptions: { keepDirtyValues: true },
  });
  const edit = useEditWorkspace(id, ({ name, timeZone, issuePrefix }, sent) => {
    const newest = { name, timeZone, issuePrefix };
    const written = form.getValues();
    for (const field of ["name", "timeZone", "issuePrefix"] as const) {
      // Something written while it was being saved stays.
      if (written[field] === sent[field]) {
        form.setValue(field, newest[field]);
      }
    }
    form.reset(newest, { keepDirtyValues: false, keepValues: true });
  });
  const save = (event: BaseSyntheticEvent) =>
    void form.handleSubmit((input) => {
      setHeld(now);
      edit.mutate(
        { input, sent: form.getValues() },
        {
          onSuccess: () => {
            toast.success("Changes saved.");
          },
          onSettled: () => {
            setHeld(null);
          },
        },
      );
    })(event);
  return { form, edit, save };
}

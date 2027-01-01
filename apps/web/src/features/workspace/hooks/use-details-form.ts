import type { Workspace } from "@company/shared";
import { useState } from "react";
import type { SubmitEvent } from "react";
import { toast } from "sonner";
import { useEditWorkspace } from "@/features/workspace/api/mutations";
import { checked, without } from "@/features/workspace/model/details";
import type { Written } from "@/features/workspace/model/details";

/** The form over the settings of a workspace. What someone else saves shows in each field that is not changed here. */
export function useDetailsForm({ id, name, timeZone, issuePrefix }: Workspace) {
  const saved = { name, timeZone, issuePrefix };
  const [written, setWritten] = useState<Written>({});
  // What is wrong shows once someone tried to save it.
  const [isTried, setIsTried] = useState(false);
  const edit = useEditWorkspace(id);
  /**
   * What says the same as the workspace is not a change. While a save is on its way nobody can tell,
   * because a field that was put back says the same as the workspace until the save is there.
   */
  const unsaved = edit.isPending ? written : without(written, saved);
  if (unsaved !== written) {
    setWritten(unsaved);
  }
  const values = { ...saved, ...unsaved };
  const { input, problems, firstWrong } = checked(values);
  const save = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsTried(true);
    if (firstWrong) {
      event.currentTarget.querySelector<HTMLInputElement>(`[name="${firstWrong}"]`)?.focus();
    }
    if (!input) {
      return;
    }
    edit.mutate(input, {
      onSuccess: () => {
        // Something written while it was being saved stays.
        setWritten((now) => without(now, values));
        setIsTried(false);
        toast.success("Changes saved.");
      },
    });
  };
  return {
    values,
    write: (change: Written) => {
      setWritten((now) => ({ ...now, ...change }));
    },
    problems: isTried ? problems : null,
    edit,
    save,
  };
}

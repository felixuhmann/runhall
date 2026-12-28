import { issueKey } from "@company/shared";
import type { ChangeIssueInput, Issue } from "@company/shared";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useShell } from "@/hooks/use-shell";
import { useIssueEdits } from "@/lib/queries";

/**
 * Changes one property or relation of the issue on the screen. `refusal` says why that did not work,
 * or a notice does when its author is on another screen by then.
 */
export function useIssueEdit(issue: Issue) {
  const { workspace } = useShell();
  const { mutateAsync, reset, isPending, data: refused } = useIssueEdits(workspace).edits;
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  return {
    /** Resolves to whether it is saved. */
    send: async (input: ChangeIssueInput) => {
      const [late] = await mutateAsync([{ issue, input }]);
      if (late && !isShown.current) {
        toast.error(`${issueKey(workspace.issuePrefix, issue.number)}: ${late.reason}`);
      }
      return !late;
    },
    isPending,
    refusal: refused?.[0]?.reason ?? null,
    forget: () => {
      if (!isPending) {
        reset();
      }
    },
  };
}

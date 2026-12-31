import { issueKey } from "@company/shared";
import { RestoreButton } from "@/components/common/trash";
import { useRestoreIssue } from "@/features/issues/api/mutations";
import { useShell } from "@/hooks/use-shell";

/** Brings an issue back from Trash. */
export function RestoreIssue({
  number,
  isSmall = false,
  onRestored,
}: {
  number: number;
  isSmall?: boolean;
  onRestored?: () => void;
}) {
  const { workspace } = useShell();
  const key = issueKey(workspace.issuePrefix, number);
  return (
    <RestoreButton
      name={key}
      success={`${key} is back in the lists.`}
      restore={useRestoreIssue(workspace.id, number)}
      isSmall={isSmall}
      onRestored={onRestored}
    />
  );
}

import { TRASH_DAYS } from "@company/shared";
import type { DealSummary } from "@company/shared";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { useTrashDeal } from "@/features/deals/api/mutations";
import { useShell } from "@/hooks/use-shell";

export function TrashDeal({
  deal: { id, name },
  isOpen,
  onOpenChange,
  onDone,
}: {
  deal: Pick<DealSummary, "id" | "name">;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onDone?: () => void;
}) {
  const { workspace } = useShell();
  const trash = useTrashDeal(workspace.id, id);
  return (
    <Confirm
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      icon={Trash2}
      title={`Move ${name} to Trash?`}
      body={`It leaves every list right away. Its follow-ups stay, without this deal until it is restored. You can restore the deal for ${TRASH_DAYS} days.`}
      action="Move to Trash"
      mutation={trash}
      onDone={() => {
        toast.success(`${name} is in Trash.`);
        onDone?.();
      }}
    />
  );
}

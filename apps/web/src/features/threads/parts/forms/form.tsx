import type { OrganizeInput, Thread } from "@company/shared";
import type { LucideIcon } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogFooter } from "@/components/ui/dialog";

export interface FormProps {
  workspaceId: string;
  userId: string;
  /** How it stood when the form opened, or after a refusal that showed how it stands now. */
  thread: Thread;
  isPending: boolean;
  error: Error | null;
  save: (change: OrganizeInput) => void;
}

export function FormButtons({
  icon,
  label,
  isPending,
  isReady,
}: {
  icon: LucideIcon;
  label: string;
  isPending: boolean;
  isReady: boolean;
}) {
  return (
    <DialogFooter>
      <DialogClose render={<Button variant="outline" />} disabled={isPending}>
        Cancel
      </DialogClose>
      <PendingButton icon={icon} type="submit" pending={isPending} disabled={!isReady}>
        {label}
      </PendingButton>
    </DialogFooter>
  );
}

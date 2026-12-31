import { useSyncExternalStore } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { askToClose, isSavingInFront, subscribe } from "@/lib/leaving";

/**
 * A dialog whose form holds a `LeaveGuard`. Closing it asks first about words that are not saved.
 * While they are on their way it stays open, because nobody can take them back then.
 */
export function FormDialog({
  isOpen = true,
  onClose,
  className = "",
  children,
  ...content
}: Pick<ComponentProps<typeof DialogContent>, "finalFocus"> & {
  className?: string;
  isOpen?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const isSaving = useSyncExternalStore(subscribe, isSavingInFront);
  return (
    <Dialog
      open={isOpen}
      onOpenChange={() => {
        askToClose(onClose);
      }}
    >
      <DialogContent
        {...content}
        className={`max-h-svh overflow-y-auto ${className}`}
        showCloseButton={!isSaving}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

export const CancelButton = ({ isSaving }: { isSaving: boolean }) => (
  <DialogClose disabled={isSaving} render={<Button variant="outline" />}>
    Cancel
  </DialogClose>
);

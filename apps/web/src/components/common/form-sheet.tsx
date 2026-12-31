import { useSyncExternalStore } from "react";
import type { ComponentProps, ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { askToClose, isSavingInFront, subscribe } from "@/lib/leaving";

/**
 * A long form at the side, which fills the screen of a phone. As in a `FormDialog`, closing it asks
 * first about words that are not saved, and it stays open while they are on their way.
 */
export function FormSheet({
  title,
  description,
  finalFocus,
  onClose,
  children,
}: Pick<ComponentProps<typeof SheetContent>, "finalFocus"> & {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const isSaving = useSyncExternalStore(subscribe, isSavingInFront);
  return (
    <Sheet
      open
      onOpenChange={() => {
        askToClose(onClose);
      }}
    >
      <SheetContent
        finalFocus={finalFocus}
        showCloseButton={!isSaving}
        className="data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  );
}

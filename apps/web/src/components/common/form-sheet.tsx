import { useSyncExternalStore } from "react";
import type { ComponentProps, ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { askToClose, isSavingIn, subscribe } from "@/lib/leaving";
import { DraftPlace, useDialogPlace } from "./draft-place.ts";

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
  const place = useDialogPlace();
  const isSaving = useSyncExternalStore(subscribe, () => isSavingIn(place.dialog));
  return (
    <Sheet
      open
      onOpenChange={() => {
        askToClose(place.dialog, onClose);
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
        <DraftPlace value={place}>{children}</DraftPlace>
      </SheetContent>
    </Sheet>
  );
}

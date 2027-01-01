import { Hand, Maximize2, Minimize2, MousePointer2, X } from "lucide-react";
import type { RefObject } from "react";
import { PendingButton } from "@/components/common/buttons";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import type { useSetDriver } from "@/features/computers/api/mutations";
import { minutesLeft } from "@/features/computers/model/desktop";
import type { Awake } from "@/features/computers/model/desktop";
import type { useFullScreen } from "@/features/computers/parts/use-full-screen";

/** Says who has control, and takes it over or hands it back. */
export function DesktopHeader({
  title,
  desktop,
  isWatching,
  change,
  handBack,
  size,
  close,
}: {
  title: string;
  desktop: Awake | null;
  isWatching: boolean;
  change: ReturnType<typeof useSetDriver>;
  handBack: RefObject<HTMLButtonElement | null>;
  /** Null when the panel has to fill the window. */
  size: ReturnType<typeof useFullScreen> | null;
  close: () => void;
}) {
  const driver = desktop?.driver;
  const control = driver?.isYou === true;
  const watching = isWatching ? "You are watching" : null;
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-40">
        <h2 className="font-medium">{title}</h2>
        <p className="text-muted-foreground">
          <span role="status">{control ? "You have control" : watching}</span>
          {control ? `. Goes back in ${minutesLeft(driver)} min without input` : null}
        </p>
      </div>
      <div className="flex gap-2">
        {desktop?.canDrive && !desktop.recording && (!driver || control) ? (
          <PendingButton
            ref={handBack}
            size="sm"
            icon={control ? Hand : MousePointer2}
            pending={change.isPending}
            onClick={() => {
              change.mutate(control ? "handBack" : "takeOver");
            }}
          >
            {control ? "Hand back" : "Take over"}
          </PendingButton>
        ) : null}
        {size && (size.isFull || control || isWatching) ? (
          <Button size="sm" variant="outline" onClick={size.toggle}>
            {size.isFull ? (
              <Minimize2 aria-hidden data-icon="inline-start" />
            ) : (
              <Maximize2 aria-hidden data-icon="inline-start" />
            )}
            {size.isFull ? "Leave full screen" : "Full screen"}
          </Button>
        ) : null}
        <IconButton label="Close computer" onClick={close}>
          <X />
        </IconButton>
      </div>
    </div>
  );
}

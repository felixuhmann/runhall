import { ComposerPrimitive } from "@assistant-ui/react";
import { ArrowUp, Square } from "lucide-react";
import { IconButton } from "@/components/common/icon-button";

/** During the work, Stop stands here, and Send next to it once there is something to send. */
export const SendButtons = ({ isWorking, isEmpty }: { isWorking: boolean; isEmpty: boolean }) => (
  <>
    {isWorking ? (
      <ComposerPrimitive.Cancel asChild>
        <IconButton variant="secondary" size="icon-lg" label="Stop" className="rounded-full">
          <Square aria-hidden className="size-3 fill-current" />
        </IconButton>
      </ComposerPrimitive.Cancel>
    ) : null}
    {!isWorking || !isEmpty ? (
      <IconButton
        variant="default"
        type="submit"
        size="icon-lg"
        label="Send"
        disabled={isEmpty}
        className="rounded-full disabled:bg-muted-foreground/40 disabled:opacity-100"
      >
        <ArrowUp aria-hidden />
      </IconButton>
    ) : null}
  </>
);

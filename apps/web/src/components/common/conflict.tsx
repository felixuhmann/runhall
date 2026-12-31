import { cn } from "cn";
import { Save, Undo2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";

/** Save is below the form and the conflict above it, so the screen moves to it once. */
export const bringIntoView = (alert: HTMLElement | null) =>
  alert?.scrollIntoView({ block: "center" });

/** Saving over a newer version names what is on screen, so a later one is never lost unseen. */
export function Conflict({
  what,
  path,
  onDiscard,
  onOverwrite,
}: {
  what: "agent" | "skill" | "routine";
  /** Where the newer one is. */
  path: string;
  onDiscard: () => void;
  onOverwrite: () => void;
}) {
  return (
    <Alert ref={bringIntoView} variant="destructive">
      <AlertTitle>Someone else changed this {what}</AlertTitle>
      <AlertDescription>
        <p>
          Your changes are still here and are not saved. Compare the two, and copy over what you
          want to keep.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={path}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Open the newer one in a new tab
          </a>
          <Button variant="outline" size="sm" onClick={onDiscard}>
            <Undo2 aria-hidden data-icon="inline-start" />
            Discard my changes
          </Button>
          <Button variant="destructive" size="sm" onClick={onOverwrite}>
            <Save aria-hidden data-icon="inline-start" />
            Save over it
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

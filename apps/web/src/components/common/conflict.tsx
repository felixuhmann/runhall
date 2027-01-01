import { cn } from "cn";
import { Save, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";

/** Save is below the form and the conflict above it, so the screen moves to it once. */
export const bringIntoView = (alert: HTMLElement | null) =>
  alert?.scrollIntoView({ block: "center" });

/** Says above a form that its words are not saved, and where the version is that counts. */
export const NotSaved = ({
  title,
  path,
  link,
  children,
}: {
  title: string;
  path: string;
  link: string;
  /** What else helps. */
  children?: ReactNode;
}) => (
  <Alert ref={bringIntoView} variant="destructive">
    <AlertTitle>{title}</AlertTitle>
    <AlertDescription>
      <p>
        Your changes are still here and are not saved. Compare the two, and copy over what you want
        to keep.
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={path}
          target="_blank"
          rel="noreferrer"
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          {link} in a new tab
        </a>
        {children}
      </div>
    </AlertDescription>
  </Alert>
);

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
    <NotSaved title={`Someone else changed this ${what}`} path={path} link="Open the newer one">
      <Button variant="outline" size="sm" onClick={onDiscard}>
        <Undo2 aria-hidden data-icon="inline-start" />
        Discard my changes
      </Button>
      <Button variant="destructive" size="sm" onClick={onOverwrite}>
        <Save aria-hidden data-icon="inline-start" />
        Save over it
      </Button>
    </NotSaved>
  );
}

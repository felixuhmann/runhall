import type { AgentRoles, ReadRole } from "@company/shared";
import { Save, Undo2 } from "lucide-react";
import { bringIntoView } from "@/components/common/conflict";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatNames } from "@/lib/format/names";

/** Names what is saved now, so that saving over it never loses something unseen. */
export function RolesConflict({
  saved,
  readRoles,
  onDiscard,
  onOverwrite,
}: {
  saved: AgentRoles;
  readRoles: Array<ReadRole>;
  onDiscard: () => void;
  onOverwrite: () => void;
}) {
  const namesOf = (ids: Array<string>) =>
    formatNames(readRoles.flatMap(({ id, name }) => (ids.includes(id) ? [name] : []))) || "no role";
  return (
    <Alert ref={bringIntoView} variant="destructive">
      <AlertTitle>Someone else changed these roles</AlertTitle>
      <AlertDescription>
        <p>
          Your choices are still here and are not saved. Saved now: it reads with{" "}
          {namesOf(saved.reads)}, and {namesOf(saved.edits)} can edit it.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onDiscard}>
            <Undo2 aria-hidden data-icon="inline-start" />
            Discard my changes
          </Button>
          <Button type="button" variant="destructive" size="sm" onClick={onOverwrite}>
            <Save aria-hidden data-icon="inline-start" />
            Save over it
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

import type { Change } from "@company/shared";
import { Clock } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import type { Work } from "@/features/chat/model/conversations";
import { useRoutineLink } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";

const DID: Record<Extract<Change, { kind: "routine" }>["did"], string> = {
  created: "Created routine",
  changed: "Updated routine",
  paused: "Paused routine",
  resumed: "Resumed routine",
  started: "Started routine",
  ended: "Ended routine",
  deleted: "Deleted routine",
};

/** What the agent did with its routines since the message above. Each opens beside the chat. */
export function RoutineLines({ work }: { work: Array<Work> }) {
  const { workspace } = useShell();
  const routineLink = useRoutineLink();
  return work.map((entry) => {
    if (entry.kind !== "result" || entry.change?.kind !== "routine" || !entry.change.routine) {
      return null;
    }
    const { did, routine } = entry.change;
    return (
      <div
        key={entry.position}
        className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-muted-foreground"
      >
        {DID[did]}
        {did === "deleted" ? (
          <span className="font-medium wrap-anywhere">{routine.name}</span>
        ) : (
          <LinkButton
            icon={Clock}
            variant="outline"
            size="sm"
            to={routineLink(workspace.id, routine.id)}
          >
            <span className="max-w-56 truncate text-foreground">{routine.name}</span>
          </LinkButton>
        )}
      </div>
    );
  });
}

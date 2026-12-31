import { useQuery } from "@tanstack/react-query";
import { Clock, FileQuestion, Trash2 } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loading } from "@/components/common/feedback";
import { trashedRoutinesQuery } from "@/features/routines/api/routines";
import { routinesPath } from "@/features/routines/model/routines";
import { RestoreRoutine } from "@/features/routines/parts/restore-routine";
import { useShell } from "@/hooks/use-shell";

/** Where a link to it leads: one in Trash can come back, and the rest is out of reach. */
export function MissingRoutine({ id }: { id: string }) {
  const { workspace } = useShell();
  const { data, isPending } = useQuery(trashedRoutinesQuery(workspace.id));
  const trashed = data?.find((routine) => routine.id === id);
  if (trashed) {
    return (
      <EmptyState
        icon={Trash2}
        title={`${trashed.name} is in Trash`}
        body={`It is a routine of ${trashed.agent.name} and does not run there. Its history comes back with it.`}
      >
        <RestoreRoutine routine={trashed} />
      </EmptyState>
    );
  }
  return isPending ? (
    <Loading />
  ) : (
    <EmptyState
      icon={FileQuestion}
      title="This routine is not here"
      body="It was deleted, or it is not for you. What its runs did stays in their threads."
    >
      <LinkButton icon={Clock} size="sm" to={routinesPath(workspace.id)}>
        All routines
      </LinkButton>
    </EmptyState>
  );
}

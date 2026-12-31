import { useQuery } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { routinesQuery } from "@/features/routines/api/routines";
import { useShell } from "@/hooks/use-shell";

/** What a routine is called now. One in Trash has no name here, like a page there. */
export function RoutineName({ id }: { id: string }) {
  const { workspace } = useShell();
  const { data: routines } = useQuery(routinesQuery(workspace.id));
  const name = routines?.find((routine) => routine.id === id)?.name;
  return (
    <>
      <Clock aria-hidden className="mr-1 inline size-4 align-text-bottom" />
      {name ?? (routines ? "A routine you cannot open" : "…")}
    </>
  );
}

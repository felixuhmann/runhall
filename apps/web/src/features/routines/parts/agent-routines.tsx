import { whensInWords } from "@company/shared";
import type { RoutineSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { agentRoutinesQuery } from "@/features/routines/api/queries";
import { canRun, routineStates } from "@/features/routines/model/routines";
import { RoutineSwitch } from "@/features/routines/parts/routine-switch";
import { useShell } from "@/hooks/use-shell";
import { useRoutineLink } from "./use-routine-at.ts";

/** When it runs, also while it is paused. */
const timesOf = ({ state, when }: RoutineSummary) =>
  state === "on" ? whensInWords(when) : `${routineStates[state]} · ${whensInWords(when)}`;

/** Above the threads of an agent. Nothing while it has none that can run. */
export function AgentRoutines({ agentId }: { agentId: string }) {
  const { workspace } = useShell();
  const routineLink = useRoutineLink();
  const { data = [] } = useQuery(agentRoutinesQuery(workspace.id, agentId));
  // One that only ran once would stay here for good. The line in its thread still opens it.
  const routines = data.filter(({ state }) => state !== "finished");
  if (routines.length === 0) {
    return null;
  }
  return (
    <section aria-label="Routines" className="flex max-h-1/2 shrink-0 flex-col px-2 pb-2">
      <h2 className="flex h-14 shrink-0 items-center pl-2.5 text-base font-semibold tracking-tight">
        Routines
      </h2>
      <ul className="divide-y overflow-y-auto rounded-lg border bg-background">
        {routines.map((routine) => (
          <li
            key={routine.id}
            className="relative flex items-center gap-3 px-3 py-2 hover:bg-sidebar-accent/60"
          >
            <Link
              to={routineLink(workspace.id, routine.id)}
              className="min-w-0 flex-1 rounded-sm outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              <span className="block truncate text-sm font-medium">{routine.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {timesOf(routine)}
              </span>
            </Link>
            {canRun(routine) ? (
              <div className="relative flex">
                <RoutineSwitch routine={routine} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

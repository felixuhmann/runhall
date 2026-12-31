import { useQuery } from "@tanstack/react-query";
import { Bot, Clock, Trash2 } from "lucide-react";
import { useState } from "react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { agentsPath } from "@/features/agents/model/agents";
import { routinesQuery } from "@/features/routines/api/routines";
import { RoutineRow } from "@/features/routines/components/routine-row";
import { groupsOf, routinesPath } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";

/** Every routine that this person sees, and whether they can rely on each. */
export function RoutinesScreen() {
  const { workspace } = useShell();
  const query = useQuery(routinesQuery(workspace.id));
  const [switched, setSwitched] = useState<string | null>(null);
  return (
    <Screen
      title="Routines"
      workspace={workspace.name}
      isDocument
      description="Work that an agent does on its own, at the times you choose."
      trail={[{ label: "Agents", to: agentsPath(workspace.id) }]}
      actions={
        <LinkButton
          icon={Trash2}
          size="sm"
          variant="outline"
          to={`${routinesPath(workspace.id)}/trash`}
        >
          <span className="max-sm:sr-only">Trash</span>
        </LinkButton>
      }
    >
      <Loaded query={query}>
        {(routines) =>
          routines.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No routines yet"
              body="Ask an agent for one in a chat, for example: “Every Friday at 16:00, sum up what happened in my projects.”"
            >
              <LinkButton icon={Bot} size="sm" to={agentsPath(workspace.id)}>
                Choose an agent
              </LinkButton>
            </EmptyState>
          ) : (
            groupsOf(routines).map((group) => (
              <section key={group.name} aria-label={group.name} className="grid gap-3">
                <h2 className="flex gap-2 text-sm font-semibold">
                  {group.name}
                  <span className="font-normal text-muted-foreground tabular-nums">
                    {group.routines.length}
                  </span>
                </h2>
                <ul className="divide-y overflow-hidden rounded-xl border">
                  {group.routines.map((routine) => (
                    <RoutineRow
                      key={routine.id}
                      routine={routine}
                      isLast={routine.id === switched}
                      onSwitch={() => {
                        setSwitched(routine.id);
                      }}
                    />
                  ))}
                </ul>
              </section>
            ))
          )
        }
      </Loaded>
    </Screen>
  );
}

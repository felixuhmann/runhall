import { useQuery } from "@tanstack/react-query";
import { Clock, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { agentsPath } from "@/features/agents/model/address";
import { routinesQuery, suggestionsQuery } from "@/features/routines/api/queries";
import { AddSuggested } from "@/features/routines/components/add-suggested";
import { EditRoutine } from "@/features/routines/components/edit-routine";
import { RoutineRow } from "@/features/routines/components/routine-row";
import { SuggestionRow } from "@/features/routines/components/suggestion-row";
import { groupsOf, routinesPath } from "@/features/routines/model/routines";
import { NewRoutine } from "@/features/routines/parts/form/new-routine";
import { SuggestionFailed } from "@/features/routines/parts/suggestion-failed";
import { useOpenSuggestion, useSuggestionAt } from "@/features/routines/parts/use-routine-at";
import { useShell } from "@/hooks/use-shell";

/** Every routine that this person sees, and whether they can rely on each. */
export function RoutinesScreen() {
  const { workspace } = useShell();
  const query = useQuery(routinesQuery(workspace.id));
  const [switched, setSwitched] = useState<string | null>(null);
  const suggested = useQuery(suggestionsQuery(workspace.id));
  const suggestionId = useOpenSuggestion();
  const suggestionAt = useSuggestionAt();
  const navigate = useNavigate();
  const [isAdding, setIsAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const add = (
    <Button
      size="sm"
      onClick={() => {
        setIsAdding(true);
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New routine
    </Button>
  );
  return (
    <Screen
      title="Routines"
      isDocument
      description="Work that an agent does on its own, at the times you choose or when something happens."
      trail={[{ label: "Agents", to: agentsPath(workspace.id) }]}
      actions={
        <>
          <LinkButton
            icon={Trash2}
            size="sm"
            variant="outline"
            to={`${routinesPath(workspace.id)}/trash`}
          >
            <span className="max-sm:sr-only">Trash</span>
          </LinkButton>
          {query.data?.length || suggested.data?.length || suggested.isLoadingError ? add : null}
        </>
      }
    >
      <SuggestionFailed what="What agents suggest" query={suggested} />
      <Loaded query={query}>
        {(routines) =>
          routines.length === 0 && suggested.data?.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No routines yet"
              body="Add one here, or ask an agent for one in a chat, for example: “Every Friday at 16:00, sum up what happened in my projects.”"
            >
              {add}
            </EmptyState>
          ) : (
            groupsOf(routines, suggested.data ?? []).map((group) => (
              <Group
                key={group.name}
                group={group}
                switched={switched}
                onSwitch={setSwitched}
                onEdit={setEditing}
              />
            ))
          )
        }
      </Loaded>
      {isAdding ? (
        <NewRoutine
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
      {suggestionId ? (
        <AddSuggested
          key={suggestionId}
          id={suggestionId}
          onClose={() => void navigate(suggestionAt(null))}
        />
      ) : null}
      {editing ? (
        <EditRoutine
          routineId={editing}
          onClose={() => {
            setEditing(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

/** The routines in one state, after what agents suggest. */
const Group = ({
  group,
  switched,
  onSwitch,
  onEdit,
}: {
  group: ReturnType<typeof groupsOf>[number];
  /** The ID of the routine that someone turned on or off last. */
  switched: string | null;
  onSwitch: (id: string) => void;
  onEdit: (id: string) => void;
}) => (
  <section aria-label={group.name} className="grid gap-3">
    <h2 className="flex gap-2 text-sm font-semibold">
      {group.name}
      <span className="font-normal text-muted-foreground tabular-nums">
        {group.routines.length + group.suggestions.length}
      </span>
    </h2>
    <ul className="divide-y overflow-hidden rounded-xl border">
      {group.suggestions.map((suggestion) => (
        <SuggestionRow key={suggestion.id} suggestion={suggestion} />
      ))}
      {group.routines.map((routine) => (
        <RoutineRow
          key={routine.id}
          routine={routine}
          isLast={routine.id === switched}
          onSwitch={() => {
            onSwitch(routine.id);
          }}
          onEdit={() => {
            onEdit(routine.id);
          }}
        />
      ))}
    </ul>
  </section>
);

import { useQuery } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { useState } from "react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { FormSheet } from "@/components/common/form-sheet";
import { agentsQuery } from "@/features/agents/api/queries";
import { suggestionQuery } from "@/features/routines/api/queries";
import { NewRoutine } from "@/features/routines/parts/form/new-routine";
import { settledText } from "@/features/routines/model/suggestions";
import { useRoutineLink } from "@/features/routines/parts/use-routine-at";
import { useShell } from "@/hooks/use-shell";

/** The form with what an agent proposed, so that someone can change it before they add it. */
export function AddSuggested({ id, onClose }: { id: string; onClose: () => void }) {
  const { me, workspace } = useShell();
  const routineLink = useRoutineLink();
  const query = useQuery(suggestionQuery(workspace.id, id));
  // Without them the form would say that nobody can use its agent any more.
  const agents = useQuery(agentsQuery(workspace.id));
  // What someone writes stays when another person decides about it meanwhile.
  const [first, setFirst] = useState(query.data);
  if (!first && query.data) {
    setFirst(query.data);
  }
  // The form has to go before the address changes, or that would ask about words that are saved.
  const [isClosed, setIsClosed] = useState(false);
  const close = () => {
    setIsClosed(true);
    onClose();
  };
  if (isClosed) {
    return null;
  }
  const isOpen = first?.state === "open";
  if (isOpen && agents.data) {
    return <NewRoutine suggestion={first} onClose={close} />;
  }
  return (
    <FormSheet
      title="Suggested routine"
      description="An agent could do this on its own."
      onClose={close}
    >
      <Loaded query={query}>
        {(suggestion) =>
          isOpen ? (
            <Loaded query={agents}>{() => null}</Loaded>
          ) : (
            <EmptyState
              icon={Clock}
              title={suggestion.content.name}
              body={settledText(suggestion, me.user.id) ?? ""}
            >
              {suggestion.state === "added" ? (
                <LinkButton icon={Clock} size="sm" to={routineLink(workspace.id, id)}>
                  Open routine
                </LinkButton>
              ) : null}
            </EmptyState>
          )
        }
      </Loaded>
    </FormSheet>
  );
}

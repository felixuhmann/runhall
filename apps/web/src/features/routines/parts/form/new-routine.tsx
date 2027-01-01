import type { RoutineSuggestion } from "@company/shared";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { FormSheet } from "@/components/common/form-sheet";
import { localTimeZone } from "@/components/common/time-zone";
import { changedIn, fitting, newValues } from "@/features/routines/model/form";
import type { RoutineValues } from "@/features/routines/model/form";
import { valuesIn } from "@/features/routines/model/suggestions";
import { AgentField } from "@/features/routines/parts/form/agent-field";
import { AudienceField } from "@/features/routines/parts/form/audience-field";
import { NotAdded } from "@/features/routines/parts/form/not-added";
import { RoutineForm } from "@/features/routines/parts/form/routine-form";
import { StartFrom } from "@/features/routines/parts/form/start-from";
import { useAddRoutine } from "@/features/routines/parts/form/use-add-routine";
import { useExampleDrafts } from "@/features/routines/parts/form/use-example-drafts";
import { useInChat } from "@/features/routines/parts/form/use-in-chat";
import { useRoutineAgent } from "@/features/routines/parts/form/use-routine-agent";

/** A new routine: an empty form, an example, or what an agent proposed. */
export function NewRoutine({
  start,
  suggestion,
  onClose,
}: {
  /** What is filled in already. Then there is nothing to begin with instead. */
  start?: Partial<RoutineValues>;
  /** Saving adds this one, as someone changed it here. */
  suggestion?: RoutineSuggestion;
  onClose: () => void;
}) {
  const openChat = useInChat();
  const [empty] = useState(() => newValues(localTimeZone));
  const [blank] = useState(() => ({ ...empty, ...(suggestion ? valuesIn(suggestion) : start) }));
  const draft = useExampleDrafts(blank);
  const { values, example, isExample } = draft;
  const who = useRoutineAgent(suggestion);
  const { agent, agentId, isPublic, isShared } = who;
  const fits = fitting(values, isShared);
  const answersHere = suggestion?.content.answersHere === true;
  const { became, forget, ...add } = useAddRoutine({
    agentId,
    isShared,
    values: fits,
    suggestion,
    onClose,
  });
  return (
    <FormSheet
      title={suggestion ? "Suggested routine" : "New routine"}
      description={
        suggestion
          ? `${suggestion.agent.name} could do this on its own. Nothing runs before you add it.`
          : "Work that an agent does on its own."
      }
      onClose={onClose}
    >
      <RoutineForm
        routine={null}
        agentId={agentId}
        isInThread={answersHere}
        isShared={isShared}
        values={values}
        hearers={suggestion?.alsoHear ?? []}
        written={changedIn(empty, fits)}
        isUnsaved={draft.isUnsaved}
        notice={
          suggestion && became ? () => <NotAdded became={became} routineId={suggestion.id} /> : null
        }
        start={
          suggestion || start ? null : (
            <StartFrom
              agentId={agentId}
              isExample={isExample}
              picked={example}
              onExamples={(next) => {
                draft.setIsExample(next);
                forget();
              }}
              onPick={(next) => {
                draft.setExample(next);
                forget();
              }}
            />
          )
        }
        agent={(isTried) => (
          <AgentField
            who={who}
            isFixed={suggestion !== undefined}
            isTried={isTried}
            isOnComputer={fits.computer !== null}
            onChange={(chosen) => {
              who.pick(chosen);
              forget();
            }}
          />
        )}
        audience={
          <AudienceField
            agent={isPublic && agent ? agent.name : null}
            isShared={isShared}
            answersTo={answersHere ? suggestion.agent.name : null}
            onShare={who.share}
          />
        }
        save={{
          action: suggestion ? { icon: Plus, label: "Add" } : { icon: Check, label: "Save" },
          ...add.state,
        }}
        chat={
          // The chat would add a second one, because only this form knows the ID of the suggestion.
          suggestion
            ? null
            : {
                label: "Create in chat",
                begin: "Create a routine.",
                open: (text) => {
                  if (agentId !== null) {
                    onClose();
                    openChat({ agentId, isShared }, text);
                  }
                },
              }
        }
        onChange={(change) => {
          draft.write(change);
          // What someone writes is for the agent that stands there, also for the only one.
          who.keep();
          forget();
        }}
        onSave={add.send}
      />
    </FormSheet>
  );
}

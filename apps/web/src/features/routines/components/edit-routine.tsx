import type { Routine } from "@company/shared";
import { Lock, MessageSquare, Users } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Conflict } from "@/components/common/conflict";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormSheet } from "@/components/common/form-sheet";
import { KeptRecord } from "@/components/common/shown";
import { AgentFace } from "@/features/people/parts/names";
import { useEditRoutine } from "@/features/routines/api/mutations";
import { routineQuery } from "@/features/routines/api/queries";
import { FixedField } from "@/features/routines/components/fixed-field";
import { RoutineForm } from "@/features/routines/components/routine-form";
import { useInChat } from "@/features/routines/hooks/use-in-chat";
import { changedIn, sentOf, valuesOf } from "@/features/routines/model/form";
import type { RoutineValues } from "@/features/routines/model/form";
import { routinePath } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";

interface Props {
  routineId: string;
  onClose: () => void;
  /** Where its words go for a change in the chat, unless that is a new thread with its agent. */
  onChat?: (routine: Routine, text: string) => void;
}

/** Keep it outside of what shows the routine, so that what someone wrote stays when that is gone. */
export function EditRoutine({ routineId, onClose, onChat }: Props) {
  const { workspace } = useShell();
  const openChat = useInChat();
  // The message box takes the focus then, so it does not go back to where the form was opened.
  const isInChat = useRef(false);
  return (
    <FormSheet
      title="Edit routine"
      description="Runs that already began keep what they were asked."
      finalFocus={() => !isInChat.current}
      onClose={onClose}
    >
      <KeptRecord query={routineQuery(workspace.id, routineId)}>
        {(query, gone) => (
          <Loaded query={query}>
            {(routine) => (
              <EditForm
                routine={routine}
                isGone={gone !== null}
                onClose={onClose}
                onChat={(text) => {
                  isInChat.current = true;
                  onClose();
                  if (onChat) {
                    onChat(routine, text);
                  } else {
                    openChat({ agentId: routine.agent.id, isShared: routine.isShared }, text);
                  }
                }}
              />
            )}
          </Loaded>
        )}
      </KeptRecord>
    </FormSheet>
  );
}

/** What someone wrote stands over the routine as it is now, so a change of something else shows at once. */
function EditForm({
  routine,
  isGone,
  onClose,
  onChat,
}: {
  routine: Routine;
  isGone: boolean;
  onClose: () => void;
  onChat: (text: string) => void;
}) {
  const { workspace } = useShell();
  const edit = useEditRoutine(routine.id);
  const [draft, setDraft] = useState<{ revision: number; changes: Partial<RoutineValues> }>({
    revision: routine.revision,
    changes: {},
  });
  const { id, agent, isShared, revision, answersIn } = routine;
  const now = valuesOf(routine);
  const written = changedIn(now, draft.changes);
  const isUnsaved = Object.keys(written).length > 0;
  const isBehind = isUnsaved && draft.revision !== revision;
  const send = () => {
    if (!isUnsaved) {
      onClose();
      return;
    }
    edit.mutate(
      { revision, changes: sentOf(written) },
      {
        onSuccess: () => {
          onClose();
          toast.success("Changes saved");
        },
      },
    );
  };
  const notice = (save: () => void) =>
    isGone ? (
      <ErrorText>
        This routine is gone, so your text cannot be saved. You can still copy it.
      </ErrorText>
    ) : (
      <Conflict
        what="routine"
        path={routinePath(workspace.id, id)}
        onDiscard={() => {
          setDraft({ revision, changes: {} });
          edit.reset();
        }}
        onOverwrite={save}
      />
    );
  return (
    <RoutineForm
      routine={routine}
      agentId={agent.id}
      isShared={isShared}
      values={{ ...now, ...draft.changes }}
      written={written}
      notice={isGone || isBehind ? notice : null}
      agent={() => (
        <FixedField label="Agent" icon={null}>
          <span className="flex items-center gap-2">
            <AgentFace face={agent.face} />
            {agent.name}
          </span>
        </FixedField>
      )}
      audience={
        <>
          <FixedField
            label="Who can use it"
            icon={isShared ? Users : Lock}
            hint="This never changes. For other people, add a new routine."
          >
            {isShared ? `Everyone with access to ${agent.name}` : "Only me"}
          </FixedField>
          <FixedField label="Answers in" icon={MessageSquare}>
            {answersIn ? "The thread where someone asked for it" : "A new thread for each run"}
          </FixedField>
        </>
      }
      save={edit}
      chat={{
        label: "Change in chat",
        begin: `Change your routine “${routine.name}”:`,
        open: onChat,
      }}
      onChange={(change) => {
        setDraft(
          isUnsaved
            ? { ...draft, changes: { ...draft.changes, ...change } }
            : { revision, changes: change },
        );
        edit.reset();
      }}
      onSave={send}
    />
  );
}

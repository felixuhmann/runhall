import { toast } from "sonner";
import { Conflict } from "@/components/common/conflict";
import { ErrorText } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { SaveBar } from "@/components/common/save-bar";
import { useSaveAgent } from "@/features/agents/api/mutations";
import { CopyAsPublic, DeleteAgent, Learns } from "@/features/agents/components/agent-actions";
import { AgentForm } from "@/features/agents/components/agent-form";
import { useTabDraft } from "@/features/agents/hooks/use-tab-draft";
import type { TabProps } from "@/features/agents/hooks/use-tab-draft";
import { agentSettingsPath } from "@/features/agents/model/address";
import { baseOf, inputOf, isSameInput, writtenIn } from "@/features/agents/model/agent";
import { useShell } from "@/hooks/use-shell";
import { useVersionedDraft } from "@/hooks/use-versioned-draft";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export function GeneralTab({ agent, isGone, onDraft }: TabProps) {
  const { workspace } = useShell();
  const { values, isUnsaved, isBehind, write, forget, settle } = useVersionedDraft({
    now: agent,
    valuesOf: inputOf,
    isSame: isSameInput,
    // A restore of the same text is no conflict.
    isNewer: (now, seen) => !isSameInput(inputOf(now), inputOf(seen)),
  });
  const change = useSaveAgent(workspace.id, agent.id, settle);
  const draft = useTabDraft(isUnsaved, writtenIn(values), onDraft);
  const save = () => {
    change.mutate(
      { ...values, base: baseOf(agent) },
      {
        onSuccess: (saved) => {
          toast.success(
            saved.newest.number === agent.newest.number
              ? "Changes saved."
              : saved.access.kind === "public"
                ? "Changes saved. Every new message to it uses them."
                : saved.shares.length > 0
                  ? "Changes saved. Teammates get them when they choose Update."
                  : "Changes saved.",
          );
        },
      },
    );
  };
  return (
    <div className="grid grid-cols-1 gap-8">
      <LeaveGuard draft={draft} />
      {isGone ? (
        <ErrorText>
          You can no longer change this agent, so your text cannot be saved. You can still copy it.
        </ErrorText>
      ) : isBehind ? (
        <Conflict
          what="agent"
          path={agentSettingsPath(workspace.id, agent.id)}
          onDiscard={() => {
            change.reset();
            forget();
          }}
          onOverwrite={save}
        />
      ) : null}
      <AgentForm
        isReadOnly={isGone}
        agentId={agent.id}
        values={values}
        isPublic={agent.access.kind === "public"}
        onChange={write}
        onSubmit={() => {
          // Enter must not save over what someone else wrote.
          if (!isBehind && !isGone) {
            save();
          }
        }}
      >
        {change.error && !isGone && !(isBehind && codeOf(change.error) === "changed_elsewhere") ? (
          <ErrorText>{explain(change.error)}</ErrorText>
        ) : null}
        {isBehind || isGone ? null : (
          <SaveBar action="Save changes" isUnsaved={isUnsaved} isPending={change.isPending} />
        )}
      </AgentForm>
      {isGone ? null : <Learns agent={agent} />}
      {agent.access.kind === "private" && !isGone ? <CopyAsPublic agent={agent} /> : null}
      {isGone ? null : (
        <DeleteAgent
          agent={agent}
          onDeleted={() => {
            draft.set(false);
          }}
        />
      )}
    </div>
  );
}

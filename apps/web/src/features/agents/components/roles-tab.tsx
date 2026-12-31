import type { Agent, ReadRole } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { SaveBar } from "@/components/common/save-bar";
import { useSetAgentRoles } from "@/features/agents/api/mutations";
import { agentQuery } from "@/features/agents/api/queries";
import { AgentRolesFields, useAccessWith } from "@/features/agents/components/agent-roles";
import { RolesConflict } from "@/features/agents/components/roles-conflict";
import { useRolesDraft } from "@/features/agents/hooks/use-roles-draft";
import { useTabDraft } from "@/features/agents/hooks/use-tab-draft";
import type { TabProps } from "@/features/agents/hooks/use-tab-draft";
import { agentPath, agentsPath } from "@/features/agents/model/address";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export function RolesTab(tab: TabProps) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(peopleQuery(workspace.id))}>
      {({ readRoles }) => <RolesForm {...tab} readRoles={readRoles} />}
    </Loaded>
  );
}

function RolesForm({
  agent,
  isGone,
  onDraft,
  readRoles,
}: TabProps & { readRoles: Array<ReadRole> }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const choice = useRolesDraft(agent);
  const { saved, roles, isUnsaved, isBehind, isAsking } = choice;
  const { isOutOfReach } = useAccessWith(roles, readRoles);
  const change = useSetAgentRoles(workspace.id, agent.id, choice.toSave, choice.forget);
  const draft = useTabDraft(isUnsaved, "", onDraft);
  const onSaved = (changed: Agent) => {
    draft.set(false);
    toast.success("Roles saved. They count from now on, also for what the agent is doing.");
    if (!changed.canEdit) {
      const next = changed.canUse ? agentPath(workspace.id, agent.id) : agentsPath(workspace.id);
      void navigate(next, { replace: true });
    }
  };
  const save = () => {
    if (isOutOfReach || !isUnsaved) {
      return;
    }
    if (choice.opensToAll) {
      change.reset();
      choice.ask();
    } else {
      change.mutate(undefined, { onSuccess: onSaved });
    }
  };
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isBehind && !isGone) {
          save();
        }
      }}
    >
      <LeaveGuard draft={draft} />
      {isGone ? (
        <ErrorText>You can no longer change this agent, so your choices cannot be saved.</ErrorText>
      ) : null}
      {isBehind && !isGone ? (
        <RolesConflict
          saved={saved}
          readRoles={readRoles}
          onDiscard={() => {
            change.reset();
            choice.forget();
          }}
          onOverwrite={save}
        />
      ) : null}
      <fieldset disabled={change.isPending || isGone} className="contents">
        <AgentRolesFields roles={roles} readRoles={readRoles} onChange={choice.write} />
      </fieldset>
      {isGone ? null : (
        <Problem isOutOfReach={isOutOfReach} error={isAsking ? null : change.error} />
      )}
      {isBehind || isGone ? null : (
        <SaveBar
          action="Save roles"
          isUnsaved={isUnsaved}
          isPending={change.isPending && !isAsking}
        />
      )}
      <Confirm
        isOpen={isAsking && !isGone}
        onOpenChange={choice.stopAsking}
        icon={Check}
        title={`Let everyone use ${agent.name}?`}
        body={`Without a role to read with, everyone in ${workspace.name} can use this agent and read its shared threads, also what it answered from pages they cannot open.`}
        action="Save roles"
        mutation={change}
        onDone={() => {
          const changed = client.getQueryData(agentQuery(workspace.id, agent.id).queryKey);
          if (changed) {
            onSaved(changed);
          }
        }}
      />
    </form>
  );
}

/** Why it cannot be saved. That someone else changed the roles is said above the form. */
function Problem({ isOutOfReach, error }: { isOutOfReach: boolean; error: Error | null }) {
  if (isOutOfReach) {
    return (
      <ErrorText>
        You could neither use nor change this agent afterwards. Keep a role you are in among those
        that can edit it.
      </ErrorText>
    );
  }
  if (!error || codeOf(error) === "changed_elsewhere") {
    return null;
  }
  return (
    <ErrorText>
      {codeOf(error) === "invalid"
        ? "This was not saved. A role may have changed meanwhile. Check the roles and try again."
        : explain(error)}
    </ErrorText>
  );
}

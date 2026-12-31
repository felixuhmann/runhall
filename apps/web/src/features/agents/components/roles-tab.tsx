import type { Agent, AgentRoles, ReadRole } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Save, Undo2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { bringIntoView } from "@/components/common/conflict";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { SaveBar } from "@/components/common/save-bar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useSetAgentRoles } from "@/features/agents/api/mutations";
import { agentQuery } from "@/features/agents/api/queries";
import { AgentRolesFields, useAccessWith } from "@/features/agents/components/agent-roles";
import { useTabDraft } from "@/features/agents/hooks/use-tab-draft";
import type { TabProps } from "@/features/agents/hooks/use-tab-draft";
import { agentPath, agentsPath } from "@/features/agents/model/address";
import { isSameRoles } from "@/features/agents/model/agent";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatNames } from "@/lib/format/names";

const NO_ROLES: AgentRoles = { reads: [], edits: [] };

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
  const { access } = agent;
  const saved = access.kind === "public" ? access : NO_ROLES;
  /** What someone chose, and the roles as they were when they began. */
  const [written, setWritten] = useState<{ on: AgentRoles; roles: AgentRoles } | null>(null);
  const edit = written && !isSameRoles(written.roles, saved) ? written : null;
  const roles = edit?.roles ?? saved;
  const isUnsaved = edit !== null;
  /** Someone else changed the roles on screen. */
  const isBehind = edit !== null && !isSameRoles(edit.on, saved);
  const { missing, canEdit } = useAccessWith(roles, readRoles);
  const isOutOfReach = missing.length > 0 && !canEdit;
  const opensToAll = saved.reads.length > 0 && roles.reads.length === 0;
  /**
   * What the question about opening the agent to everyone was asked for. Once the saved roles are
   * others, the question is gone, and someone has to choose Save over it first.
   */
  const [asked, setAsked] = useState<{ on: AgentRoles; roles: AgentRoles } | null>(null);
  const asking = asked?.on === saved ? asked : null;
  const isAsking = asking !== null;
  const { reads, edits } = asking?.roles ?? roles;
  // Naming what is there now is how someone saves over the choice of another editor.
  const base = asking?.on ?? saved;
  const change = useSetAgentRoles(workspace.id, agent.id, { reads, edits, base }, () => {
    setWritten(null);
  });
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
    if (opensToAll) {
      change.reset();
      setAsked({ on: saved, roles });
    } else {
      change.mutate(undefined, { onSuccess: onSaved });
    }
  };
  const namesOf = (ids: Array<string>) =>
    formatNames(readRoles.flatMap(({ id, name }) => (ids.includes(id) ? [name] : []))) || "no role";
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
      ) : isBehind ? (
        <Alert ref={bringIntoView} variant="destructive">
          <AlertTitle>Someone else changed these roles</AlertTitle>
          <AlertDescription>
            <p>
              Your choices are still here and are not saved. Saved now: it reads with{" "}
              {namesOf(saved.reads)}, and {namesOf(saved.edits)} can edit it.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  change.reset();
                  setWritten(null);
                }}
              >
                <Undo2 aria-hidden data-icon="inline-start" />
                Discard my changes
              </Button>
              <Button type="button" variant="destructive" size="sm" onClick={save}>
                <Save aria-hidden data-icon="inline-start" />
                Save over it
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}
      <fieldset disabled={change.isPending || isGone} className="contents">
        <AgentRolesFields
          roles={roles}
          readRoles={readRoles}
          onChange={(next) => {
            setWritten({ on: edit?.on ?? saved, roles: next });
          }}
        />
      </fieldset>
      {isGone ? null : isOutOfReach ? (
        <ErrorText>
          You could neither use nor change this agent afterwards. Keep a role you are in among those
          that can edit it.
        </ErrorText>
      ) : change.error && !isAsking && codeOf(change.error) !== "changed_elsewhere" ? (
        <ErrorText>
          {codeOf(change.error) === "invalid"
            ? "This was not saved. A role may have changed meanwhile. Check the roles and try again."
            : explain(change.error)}
        </ErrorText>
      ) : null}
      {isBehind || isGone ? null : (
        <SaveBar
          action="Save roles"
          isUnsaved={isUnsaved}
          isPending={change.isPending && !isAsking}
        />
      )}
      <Confirm
        isOpen={isAsking && !isGone}
        onOpenChange={() => {
          setAsked(null);
        }}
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

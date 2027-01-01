import { Plus } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, NotLoaded } from "@/components/common/feedback";
import { CancelButton } from "@/components/common/form-dialog";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogFooter } from "@/components/ui/dialog";
import { AgentForm } from "@/features/agents/components/agent-form";
import { AgentKind } from "@/features/agents/components/agent-kind";
import { AgentRolesFields } from "@/features/agents/components/agent-roles";
import { useNewAgent } from "@/features/agents/hooks/use-new-agent";
import type { NewAgent } from "@/features/agents/hooks/use-new-agent";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export function NewAgentForm(props: NewAgent) {
  const form = useNewAgent(props);
  const { kind, skills, isOutOfReach, isPending, error } = form;
  return (
    <AgentForm
      agentId={null}
      values={form.values}
      isPublic={kind === "public"}
      isLocked={isPending}
      before={props.from ? null : <AgentKind value={kind} onChange={form.setKind} />}
      after={
        kind === "public" ? (
          <AgentRolesFields
            roles={form.roles}
            readRoles={form.readRoles}
            onChange={form.setRoles}
          />
        ) : null
      }
      onChange={form.write}
      onSubmit={form.submit}
    >
      <LeaveGuard draft={form.draft} />
      {isOutOfReach ? (
        <ErrorText>
          You could neither use nor change this agent. Take away a role it reads with, or let a role
          you are in edit it.
        </ErrorText>
      ) : null}
      {form.isWithoutSkills && skills.isError ? (
        <NotLoaded query={skills}>
          The skills did not load. Without them this agent would have none.
        </NotLoaded>
      ) : null}
      {error && !isOutOfReach ? <ErrorText>{explainCreated(error)}</ErrorText> : null}
      <DialogFooter>
        <CancelButton isSaving={isPending} />
        <PendingButton icon={Plus} type="submit" pending={isPending} disabled={form.isLoading}>
          Create agent
        </PendingButton>
      </DialogFooter>
    </AgentForm>
  );
}

function explainCreated(error: Error) {
  switch (codeOf(error)) {
    case "already_created":
      return "An earlier try already created an agent. You find it under Agents. Create agent now adds this one too.";
    case "invalid":
      return "This was not created. A role may have changed meanwhile. Check the roles and try again.";
    default:
      return explain(error);
  }
}

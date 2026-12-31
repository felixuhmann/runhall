import type { Agent, AgentInput, AgentRoles, PickedModel } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton } from "@/components/common/form-dialog";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogFooter } from "@/components/ui/dialog";
import { useCreateAgent } from "@/features/agents/api/mutations";
import { AgentForm } from "@/features/agents/components/agent-form";
import { AgentKind } from "@/features/agents/components/agent-kind";
import { AgentRolesFields, useAccessWith } from "@/features/agents/components/agent-roles";
import { isSameSkills, writtenIn } from "@/features/agents/model/agent";
import { someFace } from "@/features/agents/model/faces";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { startingModel } from "@/features/models/model/sources";
import { skillsQuery } from "@/features/skills/api/queries";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useRetryId } from "@/hooks/use-retry-id";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export interface NewAgentFormProps {
  /** A private agent to copy as a public one, in the version this person has. It stays as it is. */
  from?: Agent | undefined;
  onCreated: (agent: Agent) => void;
}

const NO_ROLES: AgentRoles = { reads: [], edits: [] };

export function NewAgentForm({ from, onCreated }: NewAgentFormProps) {
  const { workspace } = useShell();
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const people = useQuery(peopleQuery(workspace.id));
  const readRoles = people.data?.readRoles ?? [];
  const { id: agentId, renewIfTaken } = useRetryId();
  const copied = from && (from.yours ?? from.newest);
  const [start] = useState(() => {
    const { name, face } = from ?? { name: "", face: someFace() };
    return { name, face, instructions: copied?.instructions ?? "" };
  });
  const [written, setWritten] = useState(start);
  const known = useQuery(skillsQuery(workspace.id)).data ?? [];
  const [skillIds, setSkillIds] = useState(copied?.skillIds ?? []);
  const [picked, setPicked] = useState<PickedModel | null>(copied?.model ?? null);
  const [kind, setKind] = useState<"public" | "private">("public");
  const [roles, setRoles] = useState(NO_ROLES);
  const { missing, canEdit } = useAccessWith(roles, readRoles);
  const isOutOfReach = kind === "public" && missing.length > 0 && !canEdit;
  const told: AgentInput = {
    ...written,
    model: picked ?? startingModel(choices.data),
    // A public agent works for everyone, so it gets no skill that only one person or agent has.
    skillIds:
      kind === "public"
        ? skillIds.filter((id) =>
            known.some((skill) => skill.id === id && !skill.isMine && !skill.owner),
          )
        : skillIds,
  };
  // Created before the default is known, it would have no model.
  const isLoading = !picked && choices.isPending;
  const isUnsaved =
    written.name !== start.name ||
    written.instructions !== start.instructions ||
    written.face !== start.face ||
    picked !== (copied?.model ?? null) ||
    !isSameSkills(skillIds, copied?.skillIds ?? []) ||
    roles !== NO_ROLES;
  const create = useCreateAgent(workspace.id, agentId);
  const draft = useFormDraft(isUnsaved, writtenIn(written), create.isPending);
  return (
    <AgentForm
      agentId={null}
      values={told}
      isPublic={kind === "public"}
      isLocked={create.isPending}
      before={from ? null : <AgentKind value={kind} onChange={setKind} />}
      after={
        kind === "public" ? (
          <AgentRolesFields roles={roles} readRoles={readRoles} onChange={setRoles} />
        ) : null
      }
      onChange={({ model, skillIds: chosen, ...change }) => {
        if (model) {
          setPicked(model);
        } else if (chosen) {
          setSkillIds(chosen);
        } else {
          setWritten({ ...written, ...change });
        }
      }}
      onSubmit={() => {
        if (isOutOfReach || isLoading) {
          return;
        }
        const access = kind === "public" ? { kind, ...roles } : { kind };
        create.mutate(
          { ...told, access },
          {
            onSuccess: (agent) => {
              draft.set(false);
              onCreated(agent);
            },
            onError: (error) => {
              renewIfTaken(error);
              if (codeOf(error) === "model_removed") {
                setPicked(null);
              }
            },
          },
        );
      }}
    >
      <LeaveGuard draft={draft} />
      {isOutOfReach ? (
        <ErrorText>
          You could neither use nor change this agent. Take away a role it reads with, or let a role
          you are in edit it.
        </ErrorText>
      ) : create.error ? (
        <ErrorText>
          {codeOf(create.error) === "already_created"
            ? "An earlier try already created an agent. You find it under Agents. Create agent now adds this one too."
            : codeOf(create.error) === "invalid"
              ? "This was not created. A role may have changed meanwhile. Check the roles and try again."
              : explain(create.error)}
        </ErrorText>
      ) : null}
      <DialogFooter>
        <CancelButton isSaving={create.isPending} />
        <PendingButton icon={Plus} type="submit" pending={create.isPending} disabled={isLoading}>
          Create agent
        </PendingButton>
      </DialogFooter>
    </AgentForm>
  );
}

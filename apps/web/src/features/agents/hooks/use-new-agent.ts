import type { Agent, AgentInput } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useCreateAgent } from "@/features/agents/api/mutations";
import { useAccessWith } from "@/features/agents/hooks/use-access-with";
import { isSameInput, skillsForAll, writtenIn } from "@/features/agents/model/agent";
import { someFace } from "@/features/agents/model/faces";
import { NO_ROLES } from "@/features/agents/model/roles";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { startingModel } from "@/features/models/model/sources";
import { skillsQuery } from "@/features/skills/api/queries";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useRetryId } from "@/hooks/use-retry-id";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/refusal";

export interface NewAgent {
  /** A private agent to copy as a public one, in the version this person has. It stays as it is. */
  from?: Agent | undefined;
  onCreated: (agent: Agent) => void;
}

function startOf(from: Agent | undefined): AgentInput {
  if (!from) {
    return { name: "", face: someFace(), instructions: "", model: null, skillIds: [] };
  }
  const { instructions, model, skillIds } = from.yours ?? from.newest;
  return { name: from.name, face: from.face, instructions, model, skillIds };
}

/** The form of a new agent: what it holds, what is missing, and what sends it. */
export function useNewAgent({ from, onCreated }: NewAgent) {
  const { workspace } = useShell();
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const people = useQuery(peopleQuery(workspace.id));
  const readRoles = people.data?.readRoles ?? [];
  const { id: agentId, renewIfTaken } = useRetryId();
  const [start] = useState(() => startOf(from));
  const [written, setWritten] = useState(start);
  const skills = useQuery(skillsQuery(workspace.id));
  const [kind, setKind] = useState<"public" | "private">("public");
  const [roles, setRoles] = useState(NO_ROLES);
  const access = useAccessWith(roles, readRoles);
  const isOutOfReach = kind === "public" && access.isOutOfReach;
  const told: AgentInput = {
    ...written,
    model: written.model ?? startingModel(choices.data),
    skillIds:
      kind === "public" ? skillsForAll(written.skillIds, skills.data ?? []) : written.skillIds,
  };
  // Which of them everyone can have is in the list. Created before that, it would have none.
  const isWithoutSkills = kind === "public" && written.skillIds.length > 0 && !skills.data;
  // Created before the default is known, it would have no model.
  const isLoading = (!written.model && choices.isPending) || isWithoutSkills;
  const isUnsaved = !isSameInput(written, start) || roles !== NO_ROLES;
  const create = useCreateAgent(workspace.id, agentId);
  const draft = useFormDraft(isUnsaved, writtenIn(written), create.isPending);
  return {
    values: told,
    write: (change: Partial<AgentInput>) => {
      setWritten((current) => ({ ...current, ...change }));
    },
    kind,
    setKind,
    roles,
    readRoles,
    setRoles,
    skills,
    isWithoutSkills,
    isOutOfReach,
    isLoading,
    draft,
    isPending: create.isPending,
    error: create.error,
    submit: () => {
      if (isOutOfReach || isLoading) {
        return;
      }
      create.mutate(
        { ...told, access: kind === "public" ? { kind, ...roles } : { kind } },
        {
          onSuccess: (agent) => {
            draft.set(false);
            onCreated(agent);
          },
          onError: (error) => {
            renewIfTaken(error);
            if (codeOf(error) === "model_removed") {
              setWritten((current) => ({ ...current, model: null }));
            }
          },
        },
      );
    },
  };
}

import { endpoints } from "@company/shared";
import type { Agent, AgentInput, AgentRoles, CreateAgentInput, PickedModel } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { AgentForm } from "@/features/agents/components/agent-form";
import { AgentRolesFields, useAccessWith } from "@/features/agents/components/agent-roles";
import { isSameSkills, writtenIn } from "@/features/agents/model/agents";
import { someFace } from "@/features/agents/model/faces";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { startingModel } from "@/features/models/parts/model-picker";
import { skillsQuery } from "@/features/skills/api/queries";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";
import { formDraft } from "@/lib/leaving";

interface Props {
  /** A private agent to copy as a public one, in the version this person has. It stays as it is. */
  from?: Agent | undefined;
  onCreated: (agent: Agent) => void;
}

/** Closing it asks first once someone wrote something. */
export function NewAgentDialog({
  isOpen,
  onOpenChange,
  ...props
}: Props & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <FormDialog
      isOpen={isOpen}
      onClose={() => {
        onOpenChange(false);
      }}
      className="sm:max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>{props.from ? "Copy as public agent" : "New agent"}</DialogTitle>
        <DialogDescription>
          {props.from
            ? `${props.from.name} stays private and keeps its threads. The copy works with roles of its own and starts without threads.`
            : "It knows how you want one kind of work done. Choose who it is for, and what it can read."}
        </DialogDescription>
      </DialogHeader>
      <NewAgentForm {...props} />
    </FormDialog>
  );
}

const NO_ROLES: AgentRoles = { reads: [], edits: [] };

function NewAgentForm({ from, onCreated }: Props) {
  const { workspace } = useShell();
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const people = useQuery(peopleQuery(workspace.id));
  const readRoles = people.data?.readRoles ?? [];
  // Sending it again after a lost answer must not add a second one.
  const [agentId, setAgentId] = useState(() => crypto.randomUUID());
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
  const [draft] = useState(formDraft);
  const isUnsaved =
    written.name !== start.name ||
    written.instructions !== start.instructions ||
    written.face !== start.face ||
    picked !== (copied?.model ?? null) ||
    !isSameSkills(skillIds, copied?.skillIds ?? []) ||
    roles !== NO_ROLES;
  useEffect(() => {
    draft.set(isUnsaved, writtenIn(written));
  }, [draft, isUnsaved, written]);
  const create = useChange(workspace.id, (input: CreateAgentInput) =>
    call(endpoints.createAgent, { workspaceId: workspace.id, agentId }, input),
  );
  useEffect(() => {
    draft.setSaving(create.isPending);
  }, [draft, create.isPending]);
  return (
    <AgentForm
      agentId={null}
      values={told}
      isPublic={kind === "public"}
      isLocked={create.isPending}
      before={from ? null : <Kind value={kind} onChange={setKind} />}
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
              if (codeOf(error) === "already_created") {
                setAgentId(crypto.randomUUID());
              }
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

const kinds = [
  {
    value: "public",
    title: "Public",
    text: "Works with roles of its own, the same for everyone who uses it. People can write in threads together.",
  },
  {
    value: "private",
    title: "Private",
    text: "Works with the access of whoever talks to it. Only you use it until you share it, and nobody sees the threads of someone else.",
  },
] as const;

function Kind({
  value,
  onChange,
}: {
  value: "public" | "private";
  onChange: (kind: "public" | "private") => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldTitle id={id}>Kind</FieldTitle>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={(next) => {
          onChange(next === "private" ? "private" : "public");
        }}
      >
        {kinds.map((kind) => (
          <FieldLabel key={kind.value} htmlFor={`${id}-${kind.value}`}>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>{kind.title}</FieldTitle>
                <FieldDescription>{kind.text}</FieldDescription>
              </FieldContent>
              <RadioGroupItem id={`${id}-${kind.value}`} value={kind.value} />
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      <FieldDescription>The kind cannot be changed later.</FieldDescription>
    </Field>
  );
}

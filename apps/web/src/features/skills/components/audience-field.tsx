import type { Audience } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { agentsQuery } from "@/features/agents/api/queries";
import { AgentChoice } from "@/features/agents/parts/agent-choice";
import type { AudienceChoice } from "@/features/skills/model/skills";
import { useShell } from "@/hooks/use-shell";

const audiences = [
  {
    kind: "team",
    title: "Team",
    text: "Everyone in the workspace can see and use it. Every agent can find it.",
  },
  {
    kind: "mine",
    title: "Mine",
    text: "Only you see it. It works in your own threads with private agents, never with a public agent.",
  },
  {
    kind: "agent",
    title: "One agent",
    text: "Only this agent works with it, and always has it. Whoever can edit the agent manages it.",
  },
] as const;

const ALL_KINDS: Array<Audience["kind"]> = ["team", "mine", "agent"];

/** Asks whom a new skill or plugin is for. */
export function AudienceField({
  value,
  kinds = ALL_KINDS,
  onChange,
}: {
  value: AudienceChoice;
  kinds?: Array<Audience["kind"]>;
  onChange: (audience: AudienceChoice) => void;
}) {
  const id = useId();
  /** Stays chosen while the person looks at the other two. */
  const [agentId, setAgentId] = useState(value.kind === "agent" ? value.agentId : null);
  const { workspace } = useShell();
  const agents = useQuery(agentsQuery(workspace.id)).data;
  if (!agents) {
    return null;
  }
  const offered = audiences.filter(
    ({ kind }) =>
      kinds.includes(kind) && (kind !== "agent" || agents.some(({ canEdit }) => canEdit)),
  );
  return offered.length > 1 ? (
    <Field>
      <FieldTitle id={id}>Who it is for</FieldTitle>
      <RadioGroup
        aria-labelledby={id}
        value={value.kind}
        onValueChange={(next) => {
          const kind = offered.find((it) => it.kind === next)?.kind;
          if (kind) {
            onChange(kind === "agent" ? { kind, agentId } : { kind });
          }
        }}
      >
        {offered.map(({ kind, title, text }) => (
          <FieldLabel key={kind} htmlFor={`${id}-${kind}`}>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>{title}</FieldTitle>
                <FieldDescription>{text}</FieldDescription>
              </FieldContent>
              <RadioGroupItem id={`${id}-${kind}`} value={kind} />
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      {value.kind === "agent" ? (
        <AgentChoice
          what="skill"
          value={value.agentId ?? undefined}
          onChange={(next) => {
            setAgentId(next);
            onChange({ kind: "agent", agentId: next });
          }}
        />
      ) : null}
      {value.kind === "team" ? null : (
        <FieldDescription>You can make a skill a team skill later.</FieldDescription>
      )}
    </Field>
  ) : null;
}

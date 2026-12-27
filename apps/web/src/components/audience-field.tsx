import type { Audience } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { AgentChoice } from "@/components/agent-choice";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { agentsQuery } from "@/lib/queries";
import type { AudienceChoice } from "@/lib/skills";
import { useShell } from "@/routes/shell";

const audiences = [
  {
    kind: "team",
    title: "Team",
    text: "Everyone in the workspace sees it, can start it and can manage it. Every agent can find it.",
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

/** Asks whom a new skill or plugin is for. */
export function AudienceField({
  value,
  kinds = ["team", "mine", "agent"],
  onChange,
}: {
  value: AudienceChoice;
  kinds?: Array<Audience["kind"]>;
  onChange: (audience: AudienceChoice) => void;
}) {
  const id = useId();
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
            onChange(kind === "agent" ? { kind, agentId: null } : { kind });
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
          onChange={(agentId) => {
            onChange({ kind: "agent", agentId });
          }}
        />
      ) : null}
      {value.kind === "team" ? null : (
        <FieldDescription>You can make a skill a team skill later.</FieldDescription>
      )}
    </Field>
  ) : null;
}

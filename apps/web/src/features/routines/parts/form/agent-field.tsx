import { useQuery } from "@tanstack/react-query";
import { FormField } from "@/components/common/form-field";
import { OptionSelect } from "@/components/common/option-select";
import { agentQuery } from "@/features/agents/api/queries";
import { AgentFace } from "@/features/people/parts/names";
import { FixedField } from "@/features/routines/parts/form/fixed-field";
import type { RoutineAgent } from "@/features/routines/parts/form/use-routine-agent";
import { useShell } from "@/hooks/use-shell";

interface Choice {
  who: RoutineAgent;
  /** Whether someone tried to save, so that it says what is missing. */
  isTried: boolean;
  isOnComputer: boolean;
  onChange: (agentId: string) => void;
}

/** The agent that does it. That of a suggestion stays the same. */
export function AgentField({ isFixed, ...choice }: Choice & { isFixed: boolean }) {
  const { agent } = choice.who;
  return isFixed && agent ? (
    <FixedField label="Agent" icon={null}>
      <span className="flex items-center gap-2">
        <AgentFace face={agent.face} />
        {agent.name}
      </span>
    </FixedField>
  ) : (
    <AgentSelect {...choice} />
  );
}

function AgentSelect({
  who: { agents, agentId, isGone },
  isTried,
  isOnComputer,
  onChange,
}: Choice) {
  const { workspace } = useShell();
  const { data } = useQuery({
    ...agentQuery(workspace.id, agentId ?? ""),
    enabled: agentId !== null,
  });
  const missing = isTried && agentId === null ? "Choose an agent." : undefined;
  const hasNoModel = data?.id === agentId && data?.yours?.model === null && !isOnComputer;
  return (
    <FormField
      label="Agent"
      hint={
        hasNoModel
          ? `${data.name} has no model, so its runs fail until someone chooses one in its settings.`
          : undefined
      }
      error={isGone ? "You can no longer use the agent that you chose. Choose an agent." : missing}
    >
      {(control) => (
        <OptionSelect
          {...control}
          className="w-full"
          placeholder="Choose an agent"
          value={agentId}
          options={agents.map(({ id, name, face }) => ({
            value: id,
            name,
            label: (
              <span className="flex min-w-0 items-center gap-2">
                <AgentFace face={face} />
                <span className="truncate">{name}</span>
              </span>
            ),
          }))}
          onChange={onChange}
        />
      )}
    </FormField>
  );
}

import { can } from "@company/shared";
import type { AgentSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FormField } from "@/components/common/form-field";
import { OptionSelect } from "@/components/common/option-select";
import { agentsQuery } from "@/features/agents/api/queries";
import { AgentFace } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";

const EVERY = "every";

const Named = ({ agent: { face, name } }: { agent: AgentSummary }) => (
  <>
    <AgentFace face={face} />
    <span className="truncate">{name}</span>
  </>
);

const EVERY_HINT = "Every agent can work with it, once someone chooses its tools for that agent.";

function hintOf(what: "server" | "skill", agent: AgentSummary | undefined) {
  if (!agent) {
    return "Choose one of the agents you can edit.";
  }
  if (what === "skill") {
    return undefined;
  }
  const account =
    agent.access.kind === "public" ? "an account of its own" : "the account of whoever talks to it";
  return `Only ${agent.name} can work with it, with ${account}.`;
}

/**
 * Asks which agent something new is for. Null is every agent, which is offered here only for an MCP
 * server, and undefined is not chosen yet.
 */
export function AgentChoice({
  what,
  value,
  onChange,
}: {
  what: "server" | "skill";
  value: string | null | undefined;
  onChange: (agentId: string | null) => void;
}) {
  const { workspace } = useShell();
  const agents = (useQuery(agentsQuery(workspace.id)).data ?? []).filter(({ canEdit }) => canEdit);
  const agent = agents.find(({ id }) => id === value);
  const items = [
    ...(what === "server" && can(workspace.role, "servers.manage")
      ? [{ value: EVERY, name: "Every agent", label: "Every agent" }]
      : []),
    ...agents.map((it) => ({ value: it.id, name: it.name, label: <Named agent={it} /> })),
  ];
  return (
    <FormField
      label={what === "server" ? "Who it is for" : "Agent"}
      hint={value === null ? EVERY_HINT : hintOf(what, agent)}
    >
      {(control) => (
        <OptionSelect
          {...control}
          className="w-full"
          placeholder="Choose an agent"
          options={items}
          value={value === null ? EVERY : (agent?.id ?? null)}
          onChange={(next) => {
            onChange(next === EVERY ? null : next);
          }}
        />
      )}
    </FormField>
  );
}

import { can } from "@company/shared";
import type { AgentSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FormField } from "@/components/common/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
      hint={
        value === null
          ? "Every agent can work with it, once someone chooses its tools for that agent."
          : !agent
            ? "Choose one of the agents you can edit."
            : what === "skill"
              ? undefined
              : `Only ${agent.name} can work with it, ${
                  agent.access.kind === "public"
                    ? "with an account of its own"
                    : "with the account of whoever talks to it"
                }.`
      }
    >
      {(control) => (
        <Select
          items={items}
          value={value === null ? EVERY : (agent?.id ?? null)}
          onValueChange={(next) => {
            onChange(next === EVERY ? null : next);
          }}
        >
          <SelectTrigger {...control} className="w-full">
            <SelectValue className="min-w-0" placeholder="Choose an agent" />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            {items.map((item) => (
              // Typing finds an agent by its name, without its face.
              <SelectItem key={item.value} value={item.value} label={item.name}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
}

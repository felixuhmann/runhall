import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AgentFace } from "@/features/people/parts/names";
import type { Sharing } from "@/features/threads/parts/share/use-sharing";
import { explain } from "@/lib/api/explain";

/** With which agent the copy goes on. */
export function AgentChoice({
  sharing: { agents, agent, offered, pick, isFixed },
}: {
  sharing: Sharing;
}) {
  if (agents.error) {
    return <ErrorText>{explain(agents.error)}</ErrorText>;
  }
  if (agents.data && offered.length === 0) {
    return (
      <p>Only a public agent can have a Shared thread, and there is none here that you can use.</p>
    );
  }
  return (
    <FormField label="Agent">
      {(control) => (
        <Select
          items={offered.map(({ id, name }) => ({ value: id, label: name }))}
          value={agent?.id ?? null}
          disabled={isFixed}
          onValueChange={pick}
        >
          <SelectTrigger {...control} className="w-full">
            <SelectValue className="min-w-0" placeholder="Choose a public agent" />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            {offered.map(({ id, name, face }) => (
              <SelectItem key={id} value={id} label={name}>
                <AgentFace face={face} />
                <span className="truncate">{name}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
}

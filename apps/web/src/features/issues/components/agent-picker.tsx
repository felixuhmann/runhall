import { NO_AGENT } from "@company/shared";
import type { NamedAgent } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Bot, X } from "lucide-react";
import { useState } from "react";
import { pickerTrigger } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { agentsQuery } from "@/features/agents/api/queries";
import { AgentFace } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

const REMOVE = "remove";
const GROUPS = [
  { name: "For everyone", kind: "public" },
  { name: "Only me", kind: "private" },
] as const;

/** Chooses who works on an issue. It says before the choice that the work starts with it. */
export function AgentPicker({
  value,
  onChange,
  isPlain = false,
  onOpen,
  current,
  responsible,
}: PickerProps<string | null> & {
  /** The one on the issue, which this person may not be able to use. */
  current: NamedAgent | null;
  /** The name of the assignee. */
  responsible: string | undefined;
}) {
  const { workspace } = useShell();
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  const { data, error } = useQuery(agentsQuery(workspace.id));
  const usable = (data ?? []).filter(({ canUse }) => canUse);
  const shown = [...usable, ...(current ? [current] : [])].find(({ id }) => id === value);
  const choose = (next: string | null) => {
    setIsOpen(false);
    if (next !== seen) {
      onChange(next, seen);
    }
  };
  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) {
          setSeen(value);
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger
        render={<Button {...pickerTrigger("Agent", shown?.name ?? NO_AGENT, isPlain)} />}
      >
        {shown ? <AgentFace face={shown.face} /> : <Bot aria-hidden />}
        <span className="truncate">{shown?.name ?? NO_AGENT}</span>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Agent">
        <Command
          label="Agents"
          filter={(_, letters, names = []) =>
            names.some((name) => name.toLowerCase().includes(letters.toLowerCase())) ? 1 : 0
          }
        >
          <CommandInput placeholder="Find an agent" />
          <CommandList>
            <CommandEmpty>
              {error ? explain(error) : data ? "No agents found." : "Loading agents…"}
            </CommandEmpty>
            {GROUPS.map(({ name: heading, kind }) => {
              const agents = usable.filter(({ access }) => access.kind === kind);
              return agents.length > 0 ? (
                <CommandGroup key={kind} heading={heading}>
                  {agents.map(({ id, name, face }) => (
                    <CommandItem
                      key={id}
                      value={id}
                      keywords={[name]}
                      data-checked={id === seen}
                      onSelect={() => {
                        choose(id);
                      }}
                    >
                      <AgentFace face={face} />
                      <span className="truncate">{name}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null;
            })}
            {seen === null ? null : (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem
                    value={REMOVE}
                    keywords={["Remove agent"]}
                    onSelect={() => {
                      choose(null);
                    }}
                  >
                    <X aria-hidden />
                    Remove agent
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
        <p className="px-2 text-xs text-muted-foreground">
          It starts right away and answers here.
          {responsible ? ` ${responsible} stays responsible.` : ""} Only you see the thread of an
          agent that is only yours.
        </p>
      </PopoverContent>
    </Popover>
  );
}

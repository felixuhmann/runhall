import { NO_DEAL } from "@company/shared";
import type { DealChoice } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Handshake } from "lucide-react";
import { useState } from "react";
import { FirstOptions } from "@/components/common/first-options";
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
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dealsQuery } from "@/features/deals/api/queries";
import { useShell } from "@/hooks/use-shell";

/** The deal with this ID. It is gone when somebody moved it to Trash. */
export function useDeal(dealId: string | null) {
  const { workspace } = useShell();
  const { data } = useQuery(dealsQuery(workspace.id));
  const found = data?.deals.find(({ id }) => id === dealId);
  const deal: DealChoice | null = found
    ? { id: found.id, name: found.name, companyId: found.company.id, state: found.state }
    : null;
  return { deal, isGone: dealId !== null && data !== undefined && deal === null };
}

/** The open deal that an issue is a follow-up of, those of one company first. */
export function DealPicker({
  value,
  known = null,
  companyId,
  onChange,
  onOpen,
  isPlain = false,
}: PickerProps<string | null> & {
  /** Its name, for as long as the list of deals has not loaded. */
  known?: DealChoice | null;
  companyId: string | null;
}) {
  const { workspace } = useShell();
  const { data: { deals = [] } = {} } = useQuery(dealsQuery(workspace.id));
  const { deal } = useDeal(value);
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const fitting = deals.filter(
    ({ id, name, company, state }) =>
      (state === "open" || id === seen) && `${name} ${company.name}`.toLowerCase().includes(wanted),
  );
  const name = (deal ?? (known?.id === value ? known : null))?.name ?? NO_DEAL;
  const choose = (id: string | null) => {
    setIsOpen(false);
    if (id !== seen) {
      onChange(id, seen);
    }
  };
  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) {
          setSeen(value);
          setText("");
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger render={<Button {...pickerTrigger("Deal", name, isPlain)} />}>
        <Handshake aria-hidden />
        <span className="truncate">{name}</span>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Deal">
        <Command shouldFilter={false} label="Deals">
          <CommandInput value={text} onValueChange={setText} placeholder="Find a deal…" />
          <CommandList>
            {fitting.length === 0 && wanted ? <CommandEmpty>No deal matches.</CommandEmpty> : null}
            <CommandGroup>
              {wanted ? null : (
                <CommandItem
                  value="none"
                  data-checked={seen === null}
                  onSelect={() => {
                    choose(null);
                  }}
                >
                  <Handshake aria-hidden />
                  {NO_DEAL}
                </CommandItem>
              )}
              <FirstOptions
                options={[
                  ...fitting.filter(({ company }) => company.id === companyId),
                  ...fitting.filter(({ company }) => company.id !== companyId),
                ]}
              >
                {(each) => (
                  <CommandItem
                    key={each.id}
                    value={each.id}
                    data-checked={each.id === seen}
                    onSelect={() => {
                      choose(each.id);
                    }}
                  >
                    <Handshake aria-hidden />
                    <span className="truncate">{each.name}</span>
                    <span className="truncate text-muted-foreground">{each.company.name}</span>
                  </CommandItem>
                )}
              </FirstOptions>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

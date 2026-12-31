import type { ContactSummary, CustomerName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleUserRound } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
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
import { contactsQuery } from "@/features/customers/api/queries";
import { useShell } from "@/hooks/use-shell";

const NOBODY: Array<string> = [];

/** Contacts by name, those of one company first. */
export function ContactOptions({
  companyId,
  without = NOBODY,
  chosen = null,
  onChoose,
  none,
  children,
}: {
  companyId: string | null;
  without?: Array<string>;
  chosen?: string | null;
  onChoose: (contact: ContactSummary | null) => void;
  none?: string;
  children?: ReactNode;
}) {
  const { workspace } = useShell();
  const { data: contacts = [] } = useQuery(contactsQuery(workspace.id));
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const fitting = contacts.filter(
    ({ id, name, company }) =>
      !without.includes(id) && `${name} ${company?.name ?? ""}`.toLowerCase().includes(wanted),
  );
  const isInside = ({ company }: ContactSummary) => companyId !== null && company?.id === companyId;
  const item = (contact: ContactSummary) => {
    const { id, name, company } = contact;
    return (
      <CommandItem
        key={id}
        value={id}
        data-checked={id === chosen}
        onSelect={() => {
          onChoose(contact);
        }}
      >
        <CircleUserRound aria-hidden />
        <span className="truncate">{name}</span>
        {company && company.id !== companyId ? (
          <span className="truncate text-muted-foreground">{company.name}</span>
        ) : null}
      </CommandItem>
    );
  };
  return (
    <Command shouldFilter={false} label="Contacts">
      <CommandInput value={text} onValueChange={setText} placeholder="Find a contact…" />
      <CommandList>
        {fitting.length === 0 ? (
          <CommandEmpty>{wanted ? "No contact matches." : "No more contacts."}</CommandEmpty>
        ) : null}
        <CommandGroup>
          {none !== undefined && wanted === "" ? (
            <CommandItem
              value="none"
              data-checked={chosen === null}
              onSelect={() => {
                onChoose(null);
              }}
            >
              <CircleUserRound aria-hidden />
              {none}
            </CommandItem>
          ) : null}
          <FirstOptions
            options={[
              ...fitting.filter(isInside),
              ...fitting.filter((contact) => !isInside(contact)),
            ]}
          >
            {item}
          </FirstOptions>
        </CommandGroup>
        {children}
      </CommandList>
    </Command>
  );
}

export function ContactPicker({
  label,
  none,
  current,
  companyId,
  onChange,
  isPlain = false,
  onOpen,
}: Omit<PickerProps<string | null>, "value"> & {
  label: string;
  none: string;
  current: CustomerName | null;
  companyId: string | null;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState<string | null>(null);
  const name = current?.name ?? none;
  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) {
          setSeen(current?.id ?? null);
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger render={<Button {...pickerTrigger(label, name, isPlain)} />}>
        <CircleUserRound aria-hidden />
        <span className="truncate">{name}</span>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label}>
        <ContactOptions
          companyId={companyId}
          chosen={seen}
          none={none}
          onChoose={(contact) => {
            setIsOpen(false);
            const id = contact?.id ?? null;
            if (id !== seen) {
              onChange(id, seen);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

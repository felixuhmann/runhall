import { NO_COMPANY, NO_OWNER, relationship, relationshipName } from "@company/shared";
import type { CustomerName, Relationship } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { useState } from "react";
import { Picker, assigneeOptions, pickerTrigger } from "@/components/issues/pickers";
import type { PickerProps } from "@/components/issues/pickers";
import { RelationshipIcon } from "@/components/sales/icons";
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
import { useShell } from "@/hooks/use-shell";
import { companiesQuery, peopleQuery } from "@/lib/queries";

export const relationshipOptions = relationship.options.map((value) => ({
  value,
  label: relationshipName[value],
  icon: <RelationshipIcon relationship={value} />,
}));
export const RelationshipPicker = (props: PickerProps<Relationship>) => (
  <Picker label="Relationship" options={relationshipOptions} {...props} />
);

export function OwnerPicker({
  former,
  ...props
}: PickerProps<string | null> & { former?: { userId: string; name: string } | null }) {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  return (
    <Picker
      label="Owner"
      options={assigneeOptions(data?.members ?? [], { former, nobody: NO_OWNER })}
      {...props}
    />
  );
}

/** Finds a company by its name, or takes a new one. */
export function CompanyPicker({
  current,
  onChoose,
  onCreate,
  isPlain = false,
  onOpen,
}: {
  current: CustomerName | null;
  /** `from` is what the person saw when they opened it, also when it changed since. */
  onChoose: (companyId: string | null, from: string | null) => void;
  onCreate: (name: string, from: string | null) => void;
} & Pick<PickerProps<never>, "isPlain" | "onOpen">) {
  const { workspace } = useShell();
  const { data: companies = [] } = useQuery(companiesQuery(workspace.id));
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const name = text.trim();
  const wanted = name.toLowerCase();
  const fitting = companies.filter((it) => it.name.toLowerCase().includes(wanted));
  const isNew = name !== "" && !companies.some((it) => it.name.toLowerCase() === wanted);
  const choose = (id: string | null) => {
    setIsOpen(false);
    if (id !== seen) {
      onChoose(id, seen);
    }
  };
  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) {
          setSeen(current?.id ?? null);
          setText("");
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger
        render={<Button {...pickerTrigger("Company", current?.name ?? NO_COMPANY, isPlain)} />}
      >
        <Building2 aria-hidden />
        <span className="truncate">{current?.name ?? NO_COMPANY}</span>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Company">
        <Command shouldFilter={false} label="Companies">
          <CommandInput
            value={text}
            onValueChange={setText}
            placeholder="Find or create a company…"
          />
          <CommandList>
            <CommandEmpty>No companies yet. Type a name to create one.</CommandEmpty>
            <CommandGroup>
              {name === "" ? (
                <CommandItem
                  value="none"
                  data-checked={seen === null}
                  onSelect={() => {
                    choose(null);
                  }}
                >
                  <Building2 aria-hidden />
                  {NO_COMPANY}
                </CommandItem>
              ) : null}
              {fitting.map((company) => (
                <CommandItem
                  key={company.id}
                  value={company.id}
                  data-checked={company.id === seen}
                  onSelect={() => {
                    choose(company.id);
                  }}
                >
                  <Building2 aria-hidden />
                  <span className="truncate">{company.name}</span>
                </CommandItem>
              ))}
              {isNew ? (
                <CommandItem
                  value="create"
                  onSelect={() => {
                    setIsOpen(false);
                    onCreate(name, seen);
                  }}
                >
                  <Plus aria-hidden />
                  <span className="truncate">Create company “{name}”</span>
                </CommandItem>
              ) : null}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

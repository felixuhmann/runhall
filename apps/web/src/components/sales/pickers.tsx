import {
  NO_COMPANY,
  NO_CUSTOMER,
  NO_OWNER,
  endpoints,
  relationship,
  relationshipName,
} from "@company/shared";
import type { CustomerName, Relationship } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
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
import { call } from "@/lib/api";
import { newCompany } from "@/lib/customers";
import { explain } from "@/lib/messages";
import { companiesQuery, peopleQuery, useChange } from "@/lib/queries";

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

export function CompanyPicker({
  label = "Company",
  none = NO_COMPANY,
  current,
  onChoose,
  onCreate,
  isPlain = false,
  onOpen,
}: {
  /** What the company is here, and what stands there without one. */
  label?: string;
  none?: string;
  current: CustomerName | null;
  /** `from` is what the person saw when they opened it, also when it changed since. */
  onChoose: (companyId: string | null, from: string | null) => void;
  onCreate: (name: string, from: string | null) => void;
} & Pick<PickerProps<never>, "isPlain" | "onOpen">) {
  const { workspace } = useShell();
  const { data: companies } = useQuery(companiesQuery(workspace.id));
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const name = text.trim();
  const wanted = name.toLowerCase();
  const fitting = companies?.filter((it) => it.name.toLowerCase().includes(wanted)) ?? [];
  // Before the companies are here nobody can tell, and the same name would be there twice.
  const isNew = name !== "" && companies?.every((it) => it.name.toLowerCase() !== wanted) === true;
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
      <PopoverTrigger render={<Button {...pickerTrigger(label, current?.name ?? none, isPlain)} />}>
        <Building2 aria-hidden />
        <span className="truncate">{current?.name ?? none}</span>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label}>
        <Command shouldFilter={false} label="Companies">
          <CommandInput
            value={text}
            onValueChange={setText}
            placeholder="Find or create a company…"
          />
          <CommandList>
            <CommandEmpty>
              {companies ? "No companies yet. Type a name to create one." : "Loading companies…"}
            </CommandEmpty>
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
                  {none}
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

/** The company with this ID. It is gone when somebody moved it to Trash. */
export function useCustomer(companyId: string | null) {
  const { workspace } = useShell();
  const { data } = useQuery(companiesQuery(workspace.id));
  const company = data?.find(({ id }) => id === companyId) ?? null;
  return { company, isGone: companyId !== null && data !== undefined && company === null };
}

/** Who a project or an issue is for. A company that is new is created at once. */
export function CustomerPicker({
  value,
  known = null,
  onChange,
  onOpen,
  isPlain = false,
}: PickerProps<string | null> & {
  /** Its name, for as long as the list of companies has not loaded. */
  known?: CustomerName | null;
}) {
  const { workspace } = useShell();
  const { company } = useCustomer(value);
  const create = useChange(workspace.id, (name: string) =>
    call(endpoints.createCompany, { workspaceId: workspace.id }, newCompany({ name })),
  );
  return (
    <CompanyPicker
      label="Customer"
      none={NO_CUSTOMER}
      current={company ?? (known?.id === value ? known : null)}
      isPlain={isPlain}
      {...(onOpen ? { onOpen } : null)}
      onChoose={onChange}
      onCreate={(name, from) => {
        create.mutate(name, {
          onSuccess: ({ id }) => {
            onChange(id, from);
          },
          onError: (error) => {
            toast.error(explain(error));
          },
        });
      }}
    />
  );
}

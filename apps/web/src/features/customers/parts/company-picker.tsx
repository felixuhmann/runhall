import { NO_COMPANY, NO_CUSTOMER } from "@company/shared";
import type { CustomerName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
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
import { useCreateCompany } from "@/features/customers/api/mutations";
import { companiesQuery } from "@/features/customers/api/queries";
import { newCompany } from "@/features/customers/model/company";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { OpenCompany } from "./open-company.tsx";

export function CompanyPicker({
  label = "Company",
  none = NO_COMPANY,
  isRequired = false,
  current,
  onChoose,
  onCreate,
  isPlain = false,
  onOpen,
}: {
  /** What the company is here, and what stands there without one. */
  label?: string;
  none?: string;
  isRequired?: boolean;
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
  const shown = current?.name ?? (isRequired ? `Choose a ${label.toLowerCase()}` : none);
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
      <PopoverTrigger render={<Button {...pickerTrigger(label, shown, isPlain)} />}>
        <Building2 aria-hidden />
        <span className="truncate">{shown}</span>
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
              {name === "" && !isRequired ? (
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
              <FirstOptions options={fitting}>
                {(company) => (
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
                )}
              </FirstOptions>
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

/** The company of something, with the way there. A new one is chosen once it is made. */
export function CompanyProperty({
  label,
  company,
  isRequired = false,
  children,
}: {
  label: string;
  company: CustomerName | null;
  isRequired?: boolean;
  /** The row, which gets what picks the company. */
  children: (picker: (props: Omit<PickerProps<string | null>, "value">) => ReactNode) => ReactNode;
}) {
  const { workspace } = useShell();
  const create = useCreateCompany(workspace.id);
  return (
    <>
      {children(({ onChange, onOpen, isPlain = false }) => (
        <>
          <CompanyPicker
            label={label}
            isRequired={isRequired}
            isPlain={isPlain}
            current={company}
            onOpen={() => {
              create.reset();
              onOpen?.();
            }}
            onChoose={onChange}
            onCreate={(name, from) => {
              create.mutate(newCompany({ name }), {
                onSuccess: ({ id }) => {
                  onChange(id, from);
                },
              });
            }}
          />
          {company ? <OpenCompany company={company} /> : null}
        </>
      ))}
      {create.error ? (
        <p role="alert" className="text-sm wrap-anywhere text-destructive">
          {explain(create.error)}
        </p>
      ) : null}
    </>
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
  const { company } = useCustomer(value);
  const { workspace } = useShell();
  const create = useCreateCompany(workspace.id);
  return (
    <CompanyPicker
      label="Customer"
      none={NO_CUSTOMER}
      current={company ?? (known?.id === value ? known : null)}
      isPlain={isPlain}
      {...(onOpen ? { onOpen } : null)}
      onChoose={onChange}
      onCreate={(name, from) => {
        create.mutate(newCompany({ name }), {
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

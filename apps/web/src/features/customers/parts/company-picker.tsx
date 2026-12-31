import { NO_COMPANY, NO_CUSTOMER } from "@company/shared";
import type { CustomerName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { SmallError } from "@/components/common/feedback";
import { FirstOptions } from "@/components/common/first-options";
import type { PickerProps } from "@/components/common/picker";
import { SearchList, SearchOption, SearchPicker } from "@/components/common/search-list";
import { CommandGroup } from "@/components/ui/command";
import { useCreateCompany } from "@/features/customers/api/mutations";
import { companiesQuery } from "@/features/customers/api/queries";
import { newCompany } from "@/features/customers/model/company";
import { usePick } from "@/hooks/use-pick";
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
  const pick = usePick(current?.id ?? null, onChoose, onOpen);
  const shown = current?.name ?? (isRequired ? `Choose a ${label.toLowerCase()}` : none);
  return (
    <SearchPicker
      label={label}
      name={shown}
      icon={<Building2 aria-hidden />}
      isPlain={isPlain}
      pick={pick}
    >
      <SearchList
        label="Companies"
        placeholder="Find or create a company…"
        empty={() =>
          companies ? "No companies yet. Type a name to create one." : "Loading companies…"
        }
      >
        {(typed) => {
          const wanted = typed.toLowerCase();
          const fitting = companies?.filter((it) => it.name.toLowerCase().includes(wanted)) ?? [];
          // Before the companies are here nobody can tell, and the same name would be there twice.
          const isNew =
            typed !== "" && companies?.every((it) => it.name.toLowerCase() !== wanted) === true;
          return (
            <CommandGroup>
              {typed === "" && !isRequired ? (
                <SearchOption
                  value="none"
                  icon={<Building2 aria-hidden />}
                  isChosen={pick.seen === null}
                  onChoose={() => {
                    pick.choose(null);
                  }}
                >
                  {none}
                </SearchOption>
              ) : null}
              <FirstOptions options={fitting}>
                {({ id, name }) => (
                  <SearchOption
                    key={id}
                    value={id}
                    icon={<Building2 aria-hidden />}
                    isChosen={id === pick.seen}
                    onChoose={() => {
                      pick.choose(id);
                    }}
                  >
                    {name}
                  </SearchOption>
                )}
              </FirstOptions>
              {isNew ? (
                <SearchOption
                  value="create"
                  icon={<Plus aria-hidden />}
                  onChoose={() => {
                    pick.close();
                    onCreate(typed, pick.seen);
                  }}
                >
                  Create company “{typed}”
                </SearchOption>
              ) : null}
            </CommandGroup>
          );
        }}
      </SearchList>
    </SearchPicker>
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
              create.mutate(
                { id: crypto.randomUUID(), ...newCompany({ name }) },
                {
                  onSuccess: ({ id }) => {
                    onChange(id, from);
                  },
                },
              );
            }}
          />
          {company ? <OpenCompany company={company} /> : null}
        </>
      ))}
      <SmallError>{create.error ? explain(create.error) : null}</SmallError>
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
        create.mutate(
          { id: crypto.randomUUID(), ...newCompany({ name }) },
          {
            onSuccess: ({ id }) => {
              onChange(id, from);
            },
            onError: (error) => {
              toast.error(explain(error));
            },
          },
        );
      }}
    />
  );
}

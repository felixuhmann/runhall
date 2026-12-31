import {
  NO_COMPANY,
  NO_CUSTOMER,
  NO_DEAL,
  NO_OWNER,
  NO_PROJECT,
  createDealInput,
  dealSource,
  dealSourceName,
  endpoints,
  formatMoney,
  relationship,
  relationshipName,
} from "@company/shared";
import type {
  ContactSummary,
  CustomerName,
  DealChoice,
  DealSource,
  DealStage,
  ProjectName,
  Relationship,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, Building2, Check, CircleUserRound, Coins, Handshake, Plus, X } from "lucide-react";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { toast } from "sonner";
import { FirstOptions } from "@/components/common/first-options";
import { FormField } from "@/components/common/form-field";
import { Picker, pickerTrigger } from "@/components/common/picker";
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
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { newCompany } from "@/features/customers/model/customers";
import { dealsQuery } from "@/features/deals/api/queries";
import { NO_AMOUNT, readAmount, writeAmount } from "@/features/deals/model/deals";
import { RelationshipIcon, SourceIcon, StageIcon } from "@/features/deals/parts/icons";
import { assigneeOptions } from "@/features/people/parts/person-picker";
import { projectsQuery } from "@/features/projects/api/queries";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";
import { OpenCompany } from "./open-company.tsx";

const relationshipOptions = relationship.options.map((value) => ({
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

/** Makes a company from its name alone, for a picker that offers it. */
export function useQuickCompany() {
  const { workspace } = useShell();
  return useChange(workspace.id, (name: string) =>
    call(endpoints.createCompany, { workspaceId: workspace.id }, newCompany({ name })),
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
  const create = useQuickCompany();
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
              create.mutate(name, {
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

export const stageOptions = (stages: Array<DealStage>) =>
  stages.map(({ id, name }) => ({
    value: id,
    label: name,
    icon: <StageIcon stages={stages} id={id} />,
  }));
export const StagePicker = ({
  stages,
  ...props
}: PickerProps<string> & { stages: Array<DealStage> }) => (
  <Picker label="Stage" options={stageOptions(stages)} {...props} />
);

export const NO_SOURCE = "No source";
export const sourceOptions = dealSource.options.map((value) => ({
  value,
  label: dealSourceName[value],
  icon: <SourceIcon source={value} />,
}));
export const SourcePicker = (props: PickerProps<DealSource | null>) => (
  <Picker
    label="Source"
    options={[
      { value: null, label: NO_SOURCE, icon: <SourceIcon source={null} /> },
      ...sourceOptions,
    ]}
    {...props}
  />
);

/** Asks for a value that someone types. `label` is what it is for, and `question` asks for it. */
export function TypedPicker<Value>({
  label,
  question,
  icon,
  action,
  value,
  show,
  start,
  read,
  input,
  isLong = false,
  onChange,
  isPlain = false,
  onOpen,
}: PickerProps<Value | null> & {
  label: string;
  question: string;
  icon: ReactNode;
  action: string;
  show: (value: Value) => string;
  /** The value as someone would type it. */
  start: (value: Value) => string;
  /** The value of what someone typed, or what is wrong with it. */
  read: (text: string) => { value: Value | null } | { problem: string | undefined };
  input: ComponentProps<typeof Input>;
  /** Whether it can take two lines. */
  isLong?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const name = value === null ? "None" : show(value);
  const choose = (next: Value | null) => {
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
          setText(value === null ? "" : start(value));
          setProblem(undefined);
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger render={<Button {...pickerTrigger(label, name, isPlain)} />}>
        {isPlain ? null : icon}
        <span
          title={name}
          className={
            value === null
              ? "text-muted-foreground"
              : isLong
                ? "line-clamp-2 text-left wrap-anywhere whitespace-normal"
                : "tabular-nums"
          }
        >
          {isPlain ? name : `${label}: ${name}`}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start">
        <form
          noValidate
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            // The form around it, whose dialog this stands in, is not sent.
            event.stopPropagation();
            const answer = read(text);
            if ("problem" in answer) {
              setProblem(answer.problem);
            } else {
              choose(answer.value);
            }
          }}
        >
          <FormField label={question} error={problem}>
            {(control) => (
              <Input
                {...control}
                {...input}
                autoComplete="off"
                value={text}
                onChange={({ target }) => {
                  setText(target.value);
                }}
              />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            {seen === null ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  choose(null);
                }}
              >
                <X aria-hidden data-icon="inline-start" />
                Clear
              </Button>
            )}
            <Button type="submit" size="sm">
              <Check aria-hidden data-icon="inline-start" />
              {action}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

const amount = createDealInput.shape.once;
/** Asks for an amount in the currency of the workspace. `label` is what it is for, such as Once. */
export function AmountPicker(props: PickerProps<number | null> & { label: string }) {
  const { currency } = useShell().workspace;
  return (
    <TypedPicker
      {...props}
      question={`${props.label} in ${currency}`}
      icon={<Coins aria-hidden />}
      action="Set amount"
      show={(value) => formatMoney(value, currency)}
      start={writeAmount}
      read={(text) => {
        const typed = readAmount(text);
        const { data, error } = amount.safeParse(typed);
        return error
          ? { problem: typed === undefined ? NO_AMOUNT : error.issues[0]?.message }
          : { value: data };
      }}
      input={{ inputMode: "decimal" }}
    />
  );
}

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
  const create = useQuickCompany();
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

/** The projects that a deal of this company can have: its own ones, and those without a customer. */
export function DealProjectPicker({
  companyId,
  known,
  ...props
}: PickerProps<string | null> & {
  companyId: string;
  /** What it has now, for as long as the list of projects has not loaded. */
  known: ProjectName | null;
}) {
  const { workspace } = useShell();
  const { data = [] } = useQuery(projectsQuery(workspace.id));
  const fitting = [
    ...data.filter(({ company }) => company?.id === companyId),
    ...data.filter(({ company }) => company === null),
  ];
  const projects =
    known && !fitting.some(({ id }) => id === known.id) ? [known, ...fitting] : fitting;
  return (
    <Picker
      label="Project"
      options={[
        { value: null, label: NO_PROJECT, icon: <Box aria-hidden /> },
        ...projects.map(({ id, name }) => ({ value: id, label: name, icon: <Box aria-hidden /> })),
      ]}
      {...props}
    />
  );
}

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

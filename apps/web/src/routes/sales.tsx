import {
  NO_LABEL,
  NO_OWNER,
  TRASH_DAYS,
  companyFilter,
  companyHasWords,
  companyMatches,
  contactFilter,
  contactHasWords,
  contactMatches,
  noCompanyFilter,
  noContactFilter,
  relationship,
  relationshipName,
} from "@company/shared";
import type {
  CompanyFilter,
  ContactFilter,
  CustomerKind,
  SalesKind,
  TrashedCustomer,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import {
  Building2,
  Layers,
  ListFilter,
  MessageSquareOff,
  Plus,
  Star,
  Tag,
  Trash2,
  UserRound,
  UserX,
  X,
} from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { LinkButton } from "@/components/buttons";
import { EmptyState, Loaded } from "@/components/feedback";
import { FilterChips, FilterChoices } from "@/components/filters";
import type { FilterField } from "@/components/filters";
import { AssigneeIcon } from "@/components/issues/icons";
import { CompanyTable, ContactTable } from "@/components/sales/customer-table";
import { DeleteContact } from "@/components/sales/delete-contact";
import { RelationshipIcon, customerIcon } from "@/components/sales/icons";
import { NewCompanyDialog } from "@/components/sales/new-company-dialog";
import { NewContactDialog } from "@/components/sales/new-contact-dialog";
import { RestoreCustomer } from "@/components/sales/restore-customer";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useShell } from "@/hooks/use-shell";
import {
  customerViewName,
  customersIn,
  customersPath,
  manyCustomers,
  salesPath,
  useCompanyAddress,
  useContactAddress,
} from "@/lib/customers";
import type { View } from "@/lib/customers";
import {
  companiesQuery,
  contactsQuery,
  labelsQuery,
  peopleQuery,
  trashedCustomersQuery,
} from "@/lib/queries";

function useOwnerField(): FilterField<"owner"> {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  return {
    field: "owner",
    name: "Owner",
    icon: <UserRound aria-hidden />,
    choices: [
      { value: "me", name: "Me", icon: <UserRound aria-hidden /> },
      { value: "none", name: NO_OWNER, icon: <AssigneeIcon name={undefined} /> },
      ...(data?.members ?? []).map(({ userId, name }) => ({
        value: userId,
        name,
        icon: <AssigneeIcon name={name} />,
      })),
    ],
    gone: "Former teammate",
  };
}

export function CompaniesScreen() {
  const { me, workspace } = useShell();
  const [address, setAddress] = useCompanyAddress();
  const { data: labels = [] } = useQuery(labelsQuery(workspace.id));
  const fields: Array<FilterField<keyof CompanyFilter>> = [
    {
      field: "relationship",
      name: "Relationship",
      icon: <Star aria-hidden />,
      choices: relationship.options.map((value) => ({
        value,
        name: relationshipName[value],
        icon: <RelationshipIcon relationship={value} />,
      })),
      gone: "",
    },
    useOwnerField(),
    {
      field: "label",
      name: "Label",
      icon: <Tag aria-hidden />,
      choices: [
        { value: "none", name: NO_LABEL },
        ...labels.map(({ id, name }) => ({ value: id, name })),
      ],
      gone: "Deleted label",
    },
  ];
  return (
    <CustomerList
      kind="company"
      view={address.view}
      query={useQuery(companiesQuery(workspace.id))}
      match={(company) =>
        companyMatches(company, address, me.user.id) && companyHasWords(company, address.find)
      }
      find={address.find}
      onFind={(find) => void setAddress({ find })}
      isFiltered={fields.some(({ field }) => address[field].length > 0)}
      clear={() => void setAddress(noCompanyFilter)}
      choices={
        <FilterChoices
          fields={fields}
          values={address}
          onChange={(field, values) =>
            void setAddress({ [field]: companyFilter.shape[field].parse(values) })
          }
        />
      }
      chips={
        <FilterChips
          fields={fields}
          values={address}
          onChange={(field) => void setAddress({ [field]: [] })}
        />
      }
      table={(rows) => <CompanyTable rows={rows} />}
    />
  );
}

export function ContactsScreen() {
  const { me, workspace } = useShell();
  const [address, setAddress] = useContactAddress();
  const fields: Array<FilterField<keyof ContactFilter>> = [
    useOwnerField(),
    {
      field: "contact",
      name: "Do not contact",
      icon: <MessageSquareOff aria-hidden />,
      choices: [
        { value: "allowed", name: "No" },
        { value: "never", name: "Yes" },
      ],
      gone: "",
    },
  ];
  return (
    <CustomerList
      kind="contact"
      view={address.view}
      query={useQuery(contactsQuery(workspace.id))}
      match={(contact) =>
        contactMatches(contact, address, me.user.id) && contactHasWords(contact, address.find)
      }
      find={address.find}
      onFind={(find) => void setAddress({ find })}
      isFiltered={fields.some(({ field }) => address[field].length > 0)}
      clear={() => void setAddress(noContactFilter)}
      choices={
        <FilterChoices
          fields={fields}
          values={address}
          onChange={(field, values) =>
            void setAddress({ [field]: contactFilter.shape[field].parse(values) })
          }
        />
      }
      chips={
        <FilterChips
          fields={fields}
          values={address}
          onChange={(field) => void setAddress({ [field]: [] })}
        />
      }
      table={(rows) => <ContactTable rows={rows} />}
    />
  );
}

const none: Record<CustomerKind, Record<View, { title: string; body: string }>> = {
  company: {
    all: {
      title: "No companies yet",
      body: "Customers, prospects and partners, with who works there and who looks after them.",
    },
    mine: {
      title: "You own no company",
      body: "Companies with you as their owner show up here.",
    },
  },
  contact: {
    all: {
      title: "No contacts yet",
      body: "People at your customers. The address of a contact finds their company.",
    },
    mine: {
      title: "You own no contact",
      body: "Contacts with you as their owner show up here.",
    },
  },
};

function CustomerList<Row extends Parameters<typeof customersIn>[1][number]>({
  kind,
  view,
  query,
  match,
  find,
  onFind,
  isFiltered,
  clear,
  choices,
  chips,
  table,
}: {
  kind: CustomerKind;
  view: View;
  query: UseQueryResult<Array<Row>>;
  match: (row: Row) => boolean;
  find: string;
  onFind: (words: string) => void;
  isFiltered: boolean;
  clear: () => void;
  choices: ReactNode;
  chips: ReactNode;
  table: (rows: Array<Row>) => ReactNode;
}) {
  const { me, workspace } = useShell();
  const [isAdding, setIsAdding] = useState(false);
  const many = manyCustomers[kind];
  const names = customerViewName[kind];
  const add = () => {
    setIsAdding(true);
  };
  const close = () => {
    setIsAdding(false);
  };
  const create = (
    <Button size="sm" onClick={add}>
      <Plus aria-hidden data-icon="inline-start" />
      New {kind}
    </Button>
  );
  return (
    <Screen
      isFilled
      title={names[view]}
      workspace={workspace.name}
      trail={[
        { label: "Sales", to: salesPath(workspace.id) },
        ...(view === "all" ? [] : [{ label: names.all, to: customersPath(workspace.id, kind) }]),
      ]}
      actions={create}
      tools={
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
          <Input
            type="search"
            aria-label={`Find ${many}`}
            placeholder={`Find ${many}…`}
            className="h-7 w-full sm:w-64"
            value={find}
            onChange={({ target }) => {
              onFind(target.value);
            }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
              <ListFilter aria-hidden data-icon="inline-start" />
              Filter
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-48">{choices}</DropdownMenuContent>
          </DropdownMenu>
          {isFiltered ? (
            <div
              role="group"
              aria-label="Filters"
              className="flex min-w-0 flex-wrap items-center gap-2"
            >
              {chips}
              <Button variant="ghost" size="xs" onClick={clear}>
                <X aria-hidden data-icon="inline-start" />
                Clear filters
              </Button>
            </div>
          ) : null}
        </div>
      }
    >
      <Loaded query={query}>
        {(rows) => {
          const all = customersIn(view, rows, me.user.id);
          const shown = all.filter(match);
          if (shown.length > 0) {
            return <div className="h-full overflow-y-auto border-t px-4 pb-16">{table(shown)}</div>;
          }
          if (all.length > 0) {
            return (
              <EmptyState
                icon={ListFilter}
                title={`No ${many} match`}
                body={`Other ${many} in this list are hidden by your words and filters.`}
              >
                <Button
                  variant="outline"
                  onClick={() => {
                    clear();
                    onFind("");
                  }}
                >
                  <X aria-hidden data-icon="inline-start" />
                  Clear all
                </Button>
              </EmptyState>
            );
          }
          return (
            <EmptyState icon={customerIcon[kind]} {...none[kind][view]}>
              {view === "all" ? (
                create
              ) : (
                <LinkButton icon={Layers} variant="outline" to={customersPath(workspace.id, kind)}>
                  All {many}
                </LinkButton>
              )}
            </EmptyState>
          );
        }}
      </Loaded>
      {!isAdding ? null : kind === "company" ? (
        <NewCompanyDialog onClose={close} />
      ) : (
        <NewContactDialog onClose={close} />
      )}
    </Screen>
  );
}

const lifetime = `Companies, contacts and deals are deleted for good ${TRASH_DAYS} days after they were moved here.`;

export function SalesTrash() {
  const { workspace } = useShell();
  const [deleting, setDeleting] = useState<TrashedCustomer | null>(null);
  return (
    <Screen
      title="Trash"
      workspace={workspace.name}
      trail={[{ label: "Sales", to: salesPath(workspace.id) }]}
    >
      <Loaded query={useQuery(trashedCustomersQuery(workspace.id))}>
        {(customers) =>
          customers.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">{lifetime}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Time left</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customers.map((customer) => (
                    <TrashRow
                      key={customer.id}
                      customer={customer}
                      onDelete={() => {
                        setDeleting(customer);
                      }}
                    />
                  ))}
                </TableBody>
              </Table>
            </>
          ) : (
            <EmptyState icon={Trash2} title="Trash is empty" body={lifetime} />
          )
        }
      </Loaded>
      {deleting ? (
        <DeleteContact
          contact={deleting}
          isOpen
          onOpenChange={() => {
            setDeleting(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

const kindName: Record<SalesKind, string> = {
  company: "Company",
  contact: "Contact",
  deal: "Deal",
};

function TrashRow({ customer, onDelete }: { customer: TrashedCustomer; onDelete: () => void }) {
  const { kind, name, withCompany, daysLeft } = customer;
  const Icon = customerIcon[kind];
  return (
    <TableRow>
      <TableCell className="w-full max-w-0">
        <span className="flex min-w-0 items-center gap-3">
          <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span title={name} className="truncate">
            {name}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-1 pl-7 text-xs text-muted-foreground">
          {kindName[kind]}
          {withCompany ? (
            <>
              {" · went along with "}
              <Building2 aria-hidden className="size-3 shrink-0" />
              <span className="truncate">{withCompany.name}</span>
            </>
          ) : null}
        </span>
      </TableCell>
      <TableCell>{daysLeft === 1 ? "1 day" : `${daysLeft} days`} left</TableCell>
      <TableCell>
        <span className="flex justify-end gap-2">
          {kind === "contact" ? (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Delete ${name} now`}
              onClick={onDelete}
            >
              <UserX aria-hidden data-icon="inline-start" />
              Delete now
            </Button>
          ) : null}
          <RestoreCustomer customer={customer} isSmall />
        </span>
      </TableCell>
    </TableRow>
  );
}

import {
  TRASH_DAYS,
  byField,
  companyFilter,
  companyHasWords,
  companyMatches,
  contactFilter,
  contactHasWords,
  contactMatches,
  customerOrder,
  customersInOrder,
  noCompanyFilter,
  noContactFilter,
  relationship,
  relationshipName,
} from "@company/shared";
import type {
  CompanyFilter,
  CompanySummary,
  ContactFilter,
  CustomerKind,
  FieldFilter,
  SalesField,
  SalesKind,
  TrashedCustomer,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import {
  ArrowUpDown,
  Building2,
  Layers,
  ListFilter,
  MessageSquareOff,
  Plus,
  Star,
  Trash2,
  UserX,
  X,
} from "lucide-react";
import { useState } from "react";
import type { ComponentType, ReactNode } from "react";
import { LinkButton } from "@/components/common/buttons";
import { Choose } from "@/components/common/choose";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { FilterChips, FilterChoices } from "@/components/common/filters";
import type { FilterField } from "@/components/common/filters";
import { Screen } from "@/components/common/screen";
import { ShowMore } from "@/components/common/show-more";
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
import {
  companiesQuery,
  contactsQuery,
  trashedCustomersQuery,
} from "@/features/customers/api/queries";
import { CompanyTable, ContactTable } from "@/features/customers/components/customer-table";
import { DeleteContact } from "@/features/customers/components/delete-contact";
import { NewCompanyDialog } from "@/features/customers/components/new-company-dialog";
import { RestoreCustomer } from "@/features/customers/components/restore-customer";
import {
  useCompanyAddress,
  useContactAddress,
} from "@/features/customers/hooks/use-customer-address";
import {
  customerOrderName,
  customerViewName,
  customersIn,
  customersPath,
  salesPath,
} from "@/features/customers/model/address";
import type { View } from "@/features/customers/model/address";
import { manyCustomers } from "@/features/customers/model/names";
import { useLabelField, useOwnerField } from "@/features/customers/parts/filter-fields";
import { RelationshipIcon, customerIcon } from "@/features/customers/parts/icons";
import { NewContactDialog } from "@/features/customers/parts/new-contact-dialog";
import { fieldsInTable, nameById } from "@/features/sales-fields/model/fields";
import { useFieldFilters } from "@/features/sales-fields/parts/field-filters";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { companiesTable, contactsTable } from "@/features/sales-import/model/sales-export";
import type { Table as CsvCells } from "@/features/sales-import/model/sales-export";
import { ImportButton, ListMenu } from "@/features/sales-import/parts/list-menu";
import { useShell } from "@/hooks/use-shell";
import { useShown } from "@/hooks/use-shown";

export function CompaniesScreen() {
  const { me, workspace } = useShell();
  const [address, setAddress] = useCompanyAddress();
  const { fields: own } = useFields("company");
  const fields: Array<FilterField<Exclude<keyof CompanyFilter, "fields">>> = [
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
    useLabelField(),
  ];
  return (
    <CustomerList
      kind="company"
      query={useQuery(companiesQuery(workspace.id))}
      match={(company) =>
        companyMatches(company, address, me.user.id) && companyHasWords(company, address.find, own)
      }
      address={address}
      change={(next) => void setAddress(next)}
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
      table={CompanyTable}
      csvOf={companiesTable}
    />
  );
}

export function ContactsScreen() {
  const { me, workspace } = useShell();
  const [address, setAddress] = useContactAddress();
  const { fields: own } = useFields("contact");
  const fields: Array<FilterField<Exclude<keyof ContactFilter, "fields">>> = [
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
      query={useQuery(contactsQuery(workspace.id))}
      match={(contact) =>
        contactMatches(contact, address, me.user.id) && contactHasWords(contact, address.find, own)
      }
      address={address}
      change={(next) => void setAddress(next)}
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
      table={ContactTable}
      csvOf={contactsTable}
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

/** A table has a single part, which draws its first rows at once. */
const noneFar: ReadonlySet<string> = new Set();

interface Listed {
  view: View;
  find: string;
  order: string;
  fields: Array<FieldFilter>;
}
function CustomerList<Row extends Pick<CompanySummary, "owner" | "lastContact" | "fields">>({
  kind,
  address: { view, find, order, fields: filters },
  change,
  query,
  match,
  isFiltered,
  clear,
  choices,
  chips,
  table: Rows,
  csvOf,
}: {
  kind: CustomerKind;
  address: Listed;
  change: (next: Partial<Omit<Listed, "view">>) => void;
  query: UseQueryResult<Array<Row>>;
  match: (row: Row) => boolean;
  isFiltered: boolean;
  clear: () => void;
  choices: ReactNode;
  chips: ReactNode;
  table: ComponentType<{ rows: Array<Row>; fields: Array<SalesField> }>;
  csvOf: (rows: Array<Row>, fields: Array<SalesField>) => CsvCells;
}) {
  const { me, workspace } = useShell();
  const [isAdding, setIsAdding] = useState(false);
  const many = manyCustomers[kind];
  const names = customerViewName[kind];
  const { query: fieldsQuery, fields } = useFields(kind);
  const orderField = fields.find(({ id }) => id === order) ?? null;
  const usualOrder = customerOrder.safeParse(order).data ?? "name";
  const ownFilters = useFieldFilters(fields, filters, (next) => {
    change({ fields: next });
  });
  const hasFilter = isFiltered || filters.length > 0;
  const drawn = useShown(JSON.stringify({ view, find, order, filters }), 100, noneFar);
  const all = customersIn(view, query.data ?? [], me.user.id);
  const matching = all.filter(match);
  const shown = orderField
    ? matching.toSorted(byField(orderField))
    : customersInOrder(matching, usualOrder);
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
      trail={[
        { label: "Sales", to: salesPath(workspace.id) },
        ...(view === "all" ? [] : [{ label: names.all, to: customersPath(workspace.id, kind) }]),
      ]}
      actions={
        <>
          <ListMenu
            kind={kind}
            title={names[view]}
            count={shown.length}
            table={() => csvOf(shown, fields)}
          />
          {create}
        </>
      }
      tools={
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
          <Input
            type="search"
            aria-label={`Find ${many}`}
            placeholder={`Find ${many}…`}
            className="h-7 w-full sm:w-64"
            value={find}
            onChange={({ target }) => {
              change({ find: target.value });
            }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
              <ListFilter aria-hidden data-icon="inline-start" />
              Filter
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-48">
              {choices}
              {ownFilters.choices}
            </DropdownMenuContent>
          </DropdownMenu>
          {ownFilters.dialog}
          <Choose
            label="Order"
            icon={ArrowUpDown}
            options={[...customerOrder.options, ...fields.map(({ id }) => id)]}
            names={{ ...customerOrderName, ...nameById(fields) }}
            value={orderField?.id ?? usualOrder}
            onChange={(next) => {
              change({ order: next });
            }}
          />
          {hasFilter ? (
            <div
              role="group"
              aria-label="Filters"
              className="flex min-w-0 flex-wrap items-center gap-2"
            >
              {chips}
              {ownFilters.chips}
              <Button variant="ghost" size="xs" onClick={clear}>
                <X aria-hidden data-icon="inline-start" />
                Clear filters
              </Button>
            </div>
          ) : null}
        </div>
      }
    >
      <Loaded query={fieldsQuery}>
        {() => (
          <Loaded query={query}>
            {() => {
              if (shown.length > 0) {
                return (
                  <div data-scroller className="h-full overflow-y-auto border-t px-4 pb-16">
                    <Rows
                      rows={shown.slice(0, drawn.countIn("table"))}
                      fields={fieldsInTable(fields, orderField)}
                    />
                    {shown.length > drawn.countIn("table") ? (
                      <ShowMore
                        key={drawn.countIn("table")}
                        onMore={() => {
                          drawn.more("table");
                        }}
                      />
                    ) : null}
                  </div>
                );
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
                        change({ find: "" });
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
                    <>
                      {create}
                      <ImportButton kind={kind} />
                    </>
                  ) : (
                    <LinkButton
                      icon={Layers}
                      variant="outline"
                      to={customersPath(workspace.id, kind)}
                    >
                      All {many}
                    </LinkButton>
                  )}
                </EmptyState>
              );
            }}
          </Loaded>
        )}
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
    <Screen title="Trash" trail={[{ label: "Sales", to: salesPath(workspace.id) }]}>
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

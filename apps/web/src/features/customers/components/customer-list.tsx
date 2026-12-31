import { byField, customerOrder, customersInOrder } from "@company/shared";
import type { CompanySummary, CustomerKind, FieldFilter, SalesField } from "@company/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowUpDown, Layers, ListFilter, Plus, X } from "lucide-react";
import { useState } from "react";
import type { ComponentType, ReactNode } from "react";
import { LinkButton } from "@/components/common/buttons";
import { Choose } from "@/components/common/choose";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { ActiveFilters, FilterMenu } from "@/components/common/filters";
import { ListBody } from "@/components/common/list-body";
import { Screen } from "@/components/common/screen";
import { ShowMore } from "@/components/common/show-more";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  customerOrderName,
  customerViewName,
  customersIn,
  customersPath,
  salesPath,
} from "@/features/customers/model/address";
import type { View } from "@/features/customers/model/address";
import { manyCustomers } from "@/features/customers/model/names";
import { customerIcon } from "@/features/customers/parts/icons";
import { NewContactDialog } from "@/features/customers/parts/new-contact-dialog";
import { fieldsInTable, nameById } from "@/features/sales-fields/model/fields";
import { useFieldFilters } from "@/features/sales-fields/parts/field-filters";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import type { Table as CsvCells } from "@/features/sales-import/model/sales-export";
import { ImportButton, ListMenu } from "@/features/sales-import/parts/list-menu";
import { useShell } from "@/hooks/use-shell";
import { useShown } from "@/hooks/use-shown";
import { NewCompanyDialog } from "./new-company-dialog.tsx";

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
export function CustomerList<Row extends Pick<CompanySummary, "owner" | "lastContact" | "fields">>({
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
          <FilterMenu>
            {choices}
            {ownFilters.choices}
          </FilterMenu>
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
            <ActiveFilters label="Filters" onClear={clear}>
              {chips}
              {ownFilters.chips}
            </ActiveFilters>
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
                  <ListBody>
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
                  </ListBody>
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

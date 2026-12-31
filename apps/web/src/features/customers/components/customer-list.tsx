import type { CustomerKind, SalesField } from "@company/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import type { ComponentType } from "react";
import { Loaded } from "@/components/common/feedback";
import { ListBody } from "@/components/common/list-body";
import { Screen } from "@/components/common/screen";
import { ShowMore } from "@/components/common/show-more";
import { Button } from "@/components/ui/button";
import { useCustomerList } from "@/features/customers/hooks/use-customer-list";
import type { Customer, Listed } from "@/features/customers/hooks/use-customer-list";
import { customerViewName, salesPath, trailTo } from "@/features/customers/model/address";
import { NewContactDialog } from "@/features/customers/parts/new-contact-dialog";
import type { Table as CsvCells } from "@/features/sales-import/model/sales-export";
import { ListMenu } from "@/features/sales-import/parts/list-menu";
import { useShell } from "@/hooks/use-shell";
import type { CustomerTableProps } from "./customer-cells.tsx";
import { CustomerToolbar } from "./customer-toolbar.tsx";
import type { OwnFilters } from "./customer-toolbar.tsx";
import { NewCompanyDialog } from "./new-company-dialog.tsx";
import { NoCustomers, NoMatch } from "./no-customers.tsx";

const newDialog = { company: NewCompanyDialog, contact: NewContactDialog };

/** The screen with all companies or all contacts, or with those that somebody owns. */
export function CustomerList<Row extends Customer, Field extends string>({
  kind,
  address,
  change,
  query,
  match,
  filters,
  table: Rows,
  csvOf,
}: {
  kind: CustomerKind;
  address: Listed;
  change: (next: Partial<Omit<Listed, "view">>) => void;
  query: UseQueryResult<Array<Row>>;
  match: (row: Row) => boolean;
  filters: OwnFilters<Field>;
  table: ComponentType<CustomerTableProps<Row>>;
  csvOf: (rows: Array<Row>, fields: Array<SalesField>) => CsvCells;
}) {
  const { workspace } = useShell();
  const [isAdding, setIsAdding] = useState(false);
  const { view } = address;
  const list = useCustomerList(kind, address, query, match);
  const { fields, rows, count } = list;
  const title = customerViewName[kind][view];
  const NewDialog = newDialog[kind];
  const create = (
    <Button
      size="sm"
      onClick={() => {
        setIsAdding(true);
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New {kind}
    </Button>
  );
  const body = () => {
    if (list.isEmpty) {
      return <NoCustomers kind={kind} view={view} create={create} />;
    }
    if (rows.length === 0) {
      const clear = () => {
        filters.onClear();
        change({ find: "" });
      };
      return <NoMatch kind={kind} onClear={clear} />;
    }
    return (
      <ListBody>
        <Rows rows={rows.slice(0, count)} fields={list.columns} />
        {rows.length > count ? <ShowMore key={count} onMore={list.showMore} /> : null}
      </ListBody>
    );
  };
  return (
    <Screen
      isFilled
      title={title}
      trail={
        view === "all"
          ? [{ label: "Sales", to: salesPath(workspace.id) }]
          : trailTo(workspace.id, kind)
      }
      actions={
        <>
          <ListMenu
            kind={kind}
            title={title}
            count={rows.length}
            table={() => csvOf(rows, fields)}
          />
          {create}
        </>
      }
      tools={
        <CustomerToolbar
          kind={kind}
          address={{ ...address, order: list.order }}
          fields={fields}
          filters={filters}
          change={change}
        />
      }
    >
      <Loaded query={list.fieldsQuery}>{() => <Loaded query={query}>{body}</Loaded>}</Loaded>
      {isAdding ? (
        <NewDialog
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </Screen>
  );
}

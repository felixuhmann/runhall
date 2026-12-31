import { byField, customerOrder, customersInOrder } from "@company/shared";
import type { CompanySummary, CustomerKind, FieldFilter } from "@company/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { customersIn } from "@/features/customers/model/address";
import type { View } from "@/features/customers/model/address";
import { fieldsInTable } from "@/features/sales-fields/model/fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { useShell } from "@/hooks/use-shell";
import { useShown } from "@/hooks/use-shown";

/** What the address of a list says, whatever it lists. */
export interface Listed {
  view: View;
  find: string;
  order: string;
  fields: Array<FieldFilter>;
}
/** What companies and contacts have in common. */
export type Customer = Pick<CompanySummary, "name" | "owner" | "lastContact" | "fields">;

/** A table has a single part, which draws its first rows at once. */
const noneFar: ReadonlySet<string> = new Set();

/** The companies or contacts that an address names, in its order. */
export function useCustomerList<Row extends Customer>(
  kind: CustomerKind,
  { view, find, order, fields: filters }: Listed,
  query: UseQueryResult<Array<Row>>,
  match: (row: Row) => boolean,
) {
  const { me } = useShell();
  const { query: fieldsQuery, fields } = useFields(kind);
  // A field can be deleted while an address still names it.
  const orderField = fields.find(({ id }) => id === order) ?? null;
  const usualOrder = customerOrder.safeParse(order).data ?? "name";
  const drawn = useShown(JSON.stringify({ view, find, order, filters }), 100, noneFar);
  const all = customersIn(view, query.data ?? [], me.user.id);
  const matching = all.filter(match);
  return {
    fieldsQuery,
    /** Those that the team made. */
    fields,
    /** Those that the table shows. */
    columns: fieldsInTable(fields, orderField),
    order: orderField?.id ?? usualOrder,
    /** Whether the view holds none at all, also none that does not match. */
    isEmpty: all.length === 0,
    rows: orderField
      ? matching.toSorted(byField(orderField))
      : customersInOrder(matching, usualOrder),
    /** How many of them are drawn. */
    count: drawn.countIn("table"),
    showMore: () => {
      drawn.more("table");
    },
  };
}

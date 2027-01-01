import { customerOrder } from "@company/shared";
import type { CustomerKind, SalesField } from "@company/shared";
import { ArrowUpDown } from "lucide-react";
import { Choose } from "@/components/common/choose";
import { ActiveFilters, FilterChips, FilterChoices, FilterMenu } from "@/components/common/filters";
import type { FilterField } from "@/components/common/filters";
import { Input } from "@/components/ui/input";
import type { Listed } from "@/features/customers/hooks/use-customer-list";
import { customerOrderName } from "@/features/customers/model/address";
import { manyCustomers } from "@/features/customers/model/names";
import { nameById } from "@/features/sales-fields/model/fields";
import { useFieldFilters } from "@/features/sales-fields/parts/field-filters";

/** The filters that only companies or only contacts have, by the field of the address. */
export interface OwnFilters<Field extends string> {
  fields: Array<FilterField<Field>>;
  values: Record<Field, Array<string>>;
  onChange: (field: Field, values: Array<string>) => void;
  /** Also those by the fields of the team. */
  onClear: () => void;
}

export function CustomerToolbar<Field extends string>({
  kind,
  address: { find, order, fields: fieldFilters },
  fields,
  filters,
  change,
}: {
  kind: CustomerKind;
  address: Listed;
  /** Those that the team made. */
  fields: Array<SalesField>;
  filters: OwnFilters<Field>;
  change: (next: Partial<Omit<Listed, "view">>) => void;
}) {
  const many = manyCustomers[kind];
  const { onClear, ...own } = filters;
  const byField = useFieldFilters(fields, fieldFilters, (next) => {
    change({ fields: next });
  });
  const isFiltered =
    fieldFilters.length > 0 || own.fields.some(({ field }) => own.values[field].length > 0);
  return (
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
        <FilterChoices {...own} />
        {byField.choices}
      </FilterMenu>
      {byField.dialog}
      <Choose
        label="Order"
        icon={ArrowUpDown}
        options={[...customerOrder.options, ...fields.map(({ id }) => id)]}
        names={{ ...customerOrderName, ...nameById(fields) }}
        value={order}
        onChange={(next) => {
          change({ order: next });
        }}
      />
      {isFiltered ? (
        <ActiveFilters label="Filters" onClear={onClear}>
          <FilterChips {...own} />
          {byField.chips}
        </ActiveFilters>
      ) : null}
    </div>
  );
}

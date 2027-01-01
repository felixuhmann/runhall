import { dealFilter, dealOrder } from "@company/shared";
import type { DealLayout } from "@company/shared";
import { ArrowUpDown, Columns3, List } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Choose } from "@/components/common/choose";
import {
  Chip,
  FilterChips,
  FilterChoices,
  ActiveFilters,
  FilterMenu,
} from "@/components/common/filters";
import { LayoutToggle } from "@/components/common/segmented";
import { customerViewName } from "@/features/customers/model/address";
import type { ShownDeals } from "@/features/deals/hooks/use-deal-list";
import {
  dealOrderName,
  hasDealFilter,
  hasDealScope,
  withoutDealFilters,
} from "@/features/deals/model/address";
import { sumInWords } from "@/features/deals/model/amount";
import { useDealFields } from "@/features/deals/parts/filter-fields";
import type { DealFilterField } from "@/features/deals/parts/filter-fields";
import { nameById } from "@/features/sales-fields/model/fields";
import { useFieldFilters } from "@/features/sales-fields/parts/field-filters";
import { useShell } from "@/hooks/use-shell";

const layouts: Array<{ value: DealLayout; name: string; icon: LucideIcon }> = [
  { value: "table", name: "Table", icon: List },
  { value: "board", name: "Board", icon: Columns3 },
];

export function DealToolbar({
  list: { query, fields: own, order, address, isBoard, change, deals },
  isFilterOpen,
  onFilterOpen,
  children,
}: {
  list: ShownDeals;
  isFilterOpen: boolean;
  onFilterOpen: (isOpen: boolean) => void;
  /** What can be done with the view. */
  children: ReactNode;
}) {
  const { currency } = useShell().workspace;
  const { stages = [], deals: all = [] } = query.data ?? {};
  const fields = useDealFields({ stages, deals: all }, address);
  const ownFilters = useFieldFilters(own, address.fields, (filters) => {
    change({ fields: filters });
  });
  // Every value comes from the choices of its own field, or stands in the address already.
  const set = (field: DealFilterField, values: Array<string>) => {
    change({ [field]: dealFilter.shape[field].parse(values) });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-3" role="group" aria-label="View">
      <FilterMenu opener={{ isOpen: isFilterOpen, onOpen: onFilterOpen }}>
        <FilterChoices fields={fields} values={address} onChange={set} />
        {ownFilters.choices}
      </FilterMenu>
      {ownFilters.dialog}
      <Choose
        label="Order"
        icon={ArrowUpDown}
        options={[...dealOrder.options, ...own.map(({ id }) => id)]}
        names={{ ...dealOrderName, ...nameById(own) }}
        value={typeof order === "string" ? order : order.id}
        onChange={(next) => {
          change({ order: next });
        }}
      />
      {children}
      {deals.length > 0 ? (
        <p className="text-sm text-muted-foreground tabular-nums max-sm:order-last max-sm:w-full">
          {sumInWords(deals, currency)}
        </p>
      ) : null}
      <LayoutToggle
        hint="Table or board"
        options={layouts}
        value={isBoard ? "board" : "table"}
        onChange={(layout) => {
          change({ layout });
        }}
      />
      {hasDealFilter(address) ? (
        <ActiveFilters
          className="w-full"
          onClear={() => {
            change(withoutDealFilters(address));
          }}
        >
          {hasDealScope(address) ? (
            <Chip
              words={`In ${customerViewName.deal.mine}`}
              removes={`Remove In ${customerViewName.deal.mine}`}
              onRemove={() => {
                change({ view: "all" });
              }}
            />
          ) : null}
          <FilterChips fields={fields} values={address} onChange={set} />
          {ownFilters.chips}
        </ActiveFilters>
      ) : null}
    </div>
  );
}

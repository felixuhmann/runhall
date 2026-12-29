import { closesName, dealFilter, dealOrder, noDealFilter } from "@company/shared";
import type { DealFilter } from "@company/shared";
import { ArrowUpDown, Building2, CalendarClock, Columns3, List, ListFilter, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FilterChips, FilterChoices } from "@/components/filters";
import type { FilterField } from "@/components/filters";
import { Hint } from "@/components/issues/hint";
import { Choose, Words } from "@/components/issues/toolbar";
import { useLabelField, useOwnerField } from "@/components/sales/filter-fields";
import { SourceIcon, StageIcon } from "@/components/sales/icons";
import { NO_SOURCE, sourceOptions, stageOptions } from "@/components/sales/pickers";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ShownDeals } from "@/hooks/use-deal-list";
import { useShell } from "@/hooks/use-shell";
import { dealLayout, dealOrderName, hasDealFilter, sumInWords } from "@/lib/deals";
import type { DealLayout } from "@/lib/deals";

const layouts: Record<DealLayout, { name: string; icon: LucideIcon }> = {
  table: { name: "Table", icon: List },
  board: { name: "Board", icon: Columns3 },
};

const named = ({ value, label, icon }: { value: string; label: string; icon: ReactNode }) => ({
  value,
  name: label,
  icon,
});

export function DealToolbar({
  list: { query, address, change, deals },
  isFilterOpen,
  onFilterOpen,
}: {
  list: ShownDeals;
  isFilterOpen: boolean;
  onFilterOpen: (isOpen: boolean) => void;
}) {
  const { currency } = useShell().workspace;
  const { stages = [], deals: all = [] } = query.data ?? {};
  const companies = [...new Map(all.map(({ company }) => [company.id, company.name]))];
  const fields: Array<FilterField<keyof DealFilter>> = [
    useOwnerField(),
    {
      field: "stage",
      name: "Stage",
      icon: <StageIcon stages={stages} id="" />,
      choices: stageOptions(stages).map(named),
      gone: "Deleted stage",
    },
    {
      field: "company",
      name: "Customer",
      icon: <Building2 aria-hidden />,
      choices: companies
        .map(([value, name]) => ({ value, name }))
        .toSorted((one, other) => one.name.localeCompare(other.name)),
      gone: "Customer without deals",
      search: "Find a company…",
    },
    {
      field: "closes",
      name: "Closes",
      icon: <CalendarClock aria-hidden />,
      choices: dealFilter.shape.closes.element.options.map((value) => ({
        value,
        name: closesName[value],
      })),
      gone: "",
    },
    {
      field: "source",
      name: "Source",
      icon: <SourceIcon source="referral" />,
      choices: [
        { value: "none", name: NO_SOURCE, icon: <SourceIcon source={null} /> },
        ...sourceOptions.map(named),
      ],
      gone: "",
    },
    useLabelField(),
  ];
  // Every value comes from the choices of its own field, or stands in the address already.
  const set = (field: keyof DealFilter, values: Array<string>) => {
    change({ [field]: dealFilter.shape[field].parse(values) });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-3" role="group" aria-label="View">
      <DropdownMenu open={isFilterOpen} onOpenChange={onFilterOpen}>
        <Hint label="Filter" shortcut="F">
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" aria-keyshortcuts="f" />}
          >
            <ListFilter aria-hidden data-icon="inline-start" />
            <Words>Filter</Words>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent className="w-48">
          <FilterChoices fields={fields} values={address} onChange={set} />
        </DropdownMenuContent>
      </DropdownMenu>
      <Choose
        label="Order"
        icon={ArrowUpDown}
        options={dealOrder.options}
        names={dealOrderName}
        value={address.order}
        onChange={(order) => {
          change({ order });
        }}
      />
      {deals.length > 0 ? (
        <p className="text-sm text-muted-foreground tabular-nums max-sm:order-last max-sm:w-full">
          {sumInWords(deals, currency)}
        </p>
      ) : null}
      <ToggleGroup
        className="ml-auto"
        variant="outline"
        size="sm"
        spacing={0}
        aria-label="Layout"
        value={[address.layout]}
        onValueChange={([layout]) => {
          // Pressing the one that is on would leave none.
          const next = dealLayout.find((each) => each === layout);
          if (next) {
            change({ layout: next });
          }
        }}
      >
        {dealLayout.map((layout) => {
          const { name, icon: Icon } = layouts[layout];
          return (
            <Hint key={layout} label="Table or board" shortcut="V">
              <ToggleGroupItem value={layout} aria-keyshortcuts="v">
                <Icon aria-hidden data-icon="inline-start" />
                <Words>{name}</Words>
              </ToggleGroupItem>
            </Hint>
          );
        })}
      </ToggleGroup>
      {hasDealFilter(address) ? (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
          <FilterChips fields={fields} values={address} onChange={set} />
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              change(noDealFilter);
            }}
          >
            <X aria-hidden data-icon="inline-start" />
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}

import { issueFilter, issueGroup, issueLayout, issueOrder } from "@company/shared";
import type { IssueFilter, IssueLayout } from "@company/shared";
import { ArrowUpDown, Columns3, Layers, List } from "lucide-react";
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
import { filterFields } from "@/features/issues/components/filter-fields";
import type { ShownIssues } from "@/features/issues/hooks/use-issue-list";
import { withoutFilters } from "@/features/issues/model/address";
import { hasFilter, hasScope } from "@/features/issues/model/arrangement";
import { groupByName, layoutName, orderName, viewName } from "@/features/issues/model/wording";

const layoutIcon: Record<IssueLayout, LucideIcon> = { list: List, board: Columns3 };
const layouts = issueLayout.options.map((value) => ({
  value,
  name: layoutName[value],
  icon: layoutIcon[value],
}));

export function Toolbar({
  list,
  isFilterOpen,
  onFilterOpen,
  children,
}: {
  list: ShownIssues;
  isFilterOpen: boolean;
  onFilterOpen: (isOpen: boolean) => void;
  /** What can be done with the view. */
  children: ReactNode;
}) {
  const { address, change } = list;
  const fields = filterFields(list);
  // Every value comes from the choices of its own field, or stands in the address already.
  const set = (field: keyof IssueFilter, values: Array<string>) => {
    change({ [field]: issueFilter.shape[field].parse(values) });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-3" role="group" aria-label="View">
      <FilterMenu opener={{ isOpen: isFilterOpen, onOpen: onFilterOpen }}>
        <FilterChoices fields={fields} values={address} onChange={set} />
      </FilterMenu>
      <Choose
        label="Group"
        icon={Layers}
        options={issueGroup.options}
        names={groupByName}
        value={address.group}
        onChange={(group) => {
          change({ group });
        }}
      />
      <Choose
        label="Order"
        icon={ArrowUpDown}
        options={issueOrder.options}
        names={orderName}
        value={address.order}
        onChange={(order) => {
          change({ order });
        }}
      />
      {children}
      <LayoutToggle
        hint="List or board"
        options={layouts}
        value={address.layout}
        onChange={(layout) => {
          change({ layout });
        }}
      />
      {hasFilter(address) ? (
        <ActiveFilters
          className="w-full"
          onClear={() => {
            change(withoutFilters(address));
          }}
        >
          {hasScope(address) ? (
            <Chip
              words={`In ${viewName[address.view]}`}
              removes={`Remove In ${viewName[address.view]}`}
              onRemove={() => {
                change({ view: "all" });
              }}
            />
          ) : null}
          <FilterChips fields={fields} values={address} onChange={set} />
        </ActiveFilters>
      ) : null}
    </div>
  );
}

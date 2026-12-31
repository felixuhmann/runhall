import {
  closesChoices,
  closesInWords,
  dealFilter,
  dealOrder,
  dealState,
  dealStateName,
  followUpName,
  lostReason,
  lostReasonName,
  namedPeriod,
  periodInWords,
} from "@company/shared";
import type { DealFilter, DealLayout } from "@company/shared";
import {
  ArrowUpDown,
  CalendarCheck,
  CalendarClock,
  CircleDot,
  Columns3,
  List,
  ListTodo,
  MessageCircleQuestion,
} from "lucide-react";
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
import type { FilterField } from "@/components/common/filters";
import { LayoutToggle } from "@/components/common/segmented";
import { customerViewName } from "@/features/customers/model/address";
import {
  customerField,
  useLabelField,
  useOwnerField,
} from "@/features/customers/parts/filter-fields";
import type { ShownDeals } from "@/features/deals/hooks/use-deal-list";
import {
  dealOrderName,
  hasDealFilter,
  hasDealScope,
  withoutDealFilters,
} from "@/features/deals/model/address";
import { sumInWords } from "@/features/deals/model/amount";
import { SourceIcon, StageIcon, StateIcon } from "@/features/deals/parts/icons";
import { stageOptions } from "@/features/deals/parts/stage-picker";
import { nameById } from "@/features/sales-fields/model/fields";
import { useFieldFilters } from "@/features/sales-fields/parts/field-filters";
import { useShell } from "@/hooks/use-shell";
import { NO_SOURCE, sourceOptions } from "./source-picker.tsx";

const layouts: Array<{ value: DealLayout; name: string; icon: LucideIcon }> = [
  { value: "table", name: "Table", icon: List },
  { value: "board", name: "Board", icon: Columns3 },
];

type Field = Exclude<keyof DealFilter, "fields">;

const named = ({ value, label, icon }: { value: string; label: string; icon: ReactNode }) => ({
  value,
  name: label,
  icon,
});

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
  const fields: Array<FilterField<Field>> = [
    {
      field: "state",
      name: "State",
      icon: <CircleDot aria-hidden />,
      choices: dealState.options.map((value) => ({
        value,
        name: dealStateName[value],
        icon: <StateIcon state={value} />,
      })),
      gone: "",
    },
    useOwnerField(all),
    {
      field: "stage",
      name: "Stage",
      icon: <StageIcon stages={stages} id="" />,
      choices: stageOptions(stages).map(named),
      gone: "Deleted stage",
    },
    customerField(all),
    {
      field: "closes",
      name: "Closes",
      icon: <CalendarClock aria-hidden />,
      // Two days are chosen in Reports, and stay a choice while they are on.
      choices: [...new Set([...closesChoices, ...address.closes])].map((value) => ({
        value,
        name: closesInWords(value),
      })),
      gone: "",
    },
    {
      field: "closed",
      name: "Closed",
      icon: <CalendarCheck aria-hidden />,
      choices: [...new Set([...namedPeriod.options, ...address.closed])].map((value) => ({
        value,
        name: periodInWords(value),
      })),
      gone: "",
    },
    {
      field: "lostReason",
      name: "Lost because",
      icon: <MessageCircleQuestion aria-hidden />,
      choices: lostReason.options.map((value) => ({ value, name: lostReasonName[value] })),
      gone: "",
    },
    {
      field: "followUp",
      name: "Follow-up",
      icon: <ListTodo aria-hidden />,
      choices: dealFilter.shape.followUp.element.options.map((value) => ({
        value,
        name: followUpName[value],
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
  const ownFilters = useFieldFilters(own, address.fields, (filters) => {
    change({ fields: filters });
  });
  // Every value comes from the choices of its own field, or stands in the address already.
  const set = (field: Field, values: Array<string>) => {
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

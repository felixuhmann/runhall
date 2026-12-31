import {
  closesChoices,
  closesInWords,
  dealFilter,
  dealState,
  dealStateName,
  followUpName,
  lostReason,
  lostReasonName,
  namedPeriod,
  periodInWords,
} from "@company/shared";
import type { DealFilter, DealStage, DealSummary } from "@company/shared";
import {
  CalendarCheck,
  CalendarClock,
  CircleDot,
  ListTodo,
  MessageCircleQuestion,
} from "lucide-react";
import type { ReactNode } from "react";
import type { FilterField } from "@/components/common/filters";
import {
  customerField,
  useLabelField,
  useOwnerField,
} from "@/features/customers/parts/filter-fields";
import { SourceIcon, StageIcon, StateIcon } from "./icons.tsx";
import { NO_SOURCE, sourceOptions } from "./source-picker.tsx";
import { stageOptions } from "./stage-picker.tsx";

export type DealFilterField = Exclude<keyof DealFilter, "fields">;

const named = ({ value, label, icon }: { value: string; label: string; icon: ReactNode }) => ({
  value,
  name: label,
  icon,
});

const stateField: FilterField<"state"> = {
  field: "state",
  name: "State",
  icon: <CircleDot aria-hidden />,
  choices: dealState.options.map((value) => ({
    value,
    name: dealStateName[value],
    icon: <StateIcon state={value} />,
  })),
  gone: "",
};
const stageField = (stages: Array<DealStage>): FilterField<"stage"> => ({
  field: "stage",
  name: "Stage",
  icon: <StageIcon stages={stages} id="" />,
  choices: stageOptions(stages).map(named),
  gone: "Deleted stage",
});
/** Two days are chosen in Reports, and stay a choice while they are on. */
const closesField = (chosen: DealFilter["closes"]): FilterField<"closes"> => ({
  field: "closes",
  name: "Closes",
  icon: <CalendarClock aria-hidden />,
  choices: [...new Set([...closesChoices, ...chosen])].map((value) => ({
    value,
    name: closesInWords(value),
  })),
  gone: "",
});
const closedField = (chosen: DealFilter["closed"]): FilterField<"closed"> => ({
  field: "closed",
  name: "Closed",
  icon: <CalendarCheck aria-hidden />,
  choices: [...new Set([...namedPeriod.options, ...chosen])].map((value) => ({
    value,
    name: periodInWords(value),
  })),
  gone: "",
});
const lostReasonField: FilterField<"lostReason"> = {
  field: "lostReason",
  name: "Lost because",
  icon: <MessageCircleQuestion aria-hidden />,
  choices: lostReason.options.map((value) => ({ value, name: lostReasonName[value] })),
  gone: "",
};
const followUpField: FilterField<"followUp"> = {
  field: "followUp",
  name: "Follow-up",
  icon: <ListTodo aria-hidden />,
  choices: dealFilter.shape.followUp.element.options.map((value) => ({
    value,
    name: followUpName[value],
  })),
  gone: "",
};
const sourceField: FilterField<"source"> = {
  field: "source",
  name: "Source",
  icon: <SourceIcon source="referral" />,
  choices: [
    { value: "none", name: NO_SOURCE, icon: <SourceIcon source={null} /> },
    ...sourceOptions.map(named),
  ],
  gone: "",
};

/** What a list of deals can be narrowed by. `chosen` are the filters that are on. */
export function useDealFields(
  { stages, deals }: { stages: Array<DealStage>; deals: Array<DealSummary> },
  chosen: Pick<DealFilter, "closes" | "closed">,
): Array<FilterField<DealFilterField>> {
  const owner = useOwnerField(deals);
  const label = useLabelField();
  return [
    stateField,
    owner,
    stageField(stages),
    customerField(deals),
    closesField(chosen.closes),
    closedField(chosen.closed),
    lostReasonField,
    followUpField,
    sourceField,
    label,
  ];
}

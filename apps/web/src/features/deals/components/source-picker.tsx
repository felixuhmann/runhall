import { dealSource, dealSourceName } from "@company/shared";
import type { DealSource } from "@company/shared";
import { Picker } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { SourceIcon } from "@/features/deals/parts/icons";

export const NO_SOURCE = "No source";
export const sourceOptions = dealSource.options.map((value) => ({
  value,
  label: dealSourceName[value],
  icon: <SourceIcon source={value} />,
}));
export const SourcePicker = (props: PickerProps<DealSource | null>) => (
  <Picker
    label="Source"
    options={[
      { value: null, label: NO_SOURCE, icon: <SourceIcon source={null} /> },
      ...sourceOptions,
    ]}
    {...props}
  />
);

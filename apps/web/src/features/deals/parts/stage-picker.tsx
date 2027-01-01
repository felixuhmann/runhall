import type { DealStage } from "@company/shared";
import { Picker } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { StageIcon } from "./icons.tsx";

export const stageOptions = (stages: Array<DealStage>) =>
  stages.map(({ id, name }) => ({
    value: id,
    label: name,
    icon: <StageIcon stages={stages} id={id} />,
  }));
export const StagePicker = ({
  stages,
  ...props
}: PickerProps<string> & { stages: Array<DealStage>; isLocked?: boolean }) => (
  <Picker label="Stage" options={stageOptions(stages)} {...props} />
);

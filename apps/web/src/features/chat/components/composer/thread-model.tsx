import type { ModelChoices, ThreadModel } from "@company/shared";
import { withoutDevices } from "@/features/models/model/sources";
import type { ModelSource } from "@/features/models/model/sources";
import { ModelName, ModelPicker } from "@/features/models/parts/model-picker";

/** The model of a thread. Only its name while the thread keeps it, or has no other to take. */
export const ModelOfThread = ({
  choices,
  offered,
  sources,
  model,
  picked,
  mayPick,
  isShared,
  onOpen,
  onChange,
}: {
  choices: ModelChoices;
  offered: Array<ModelSource>;
  /** Those of `offered` that it can take. */
  sources: Array<ModelSource>;
  model: ThreadModel | null;
  /** One that waits for the next message. */
  picked: ThreadModel | null;
  mayPick: boolean;
  isShared: boolean;
  onOpen: () => void;
  onChange: (model: ThreadModel) => void;
}) =>
  model && !(mayPick && sources.length > 0) ? (
    <ModelName sources={offered} value={model} />
  ) : (
    <ModelPicker
      sources={sources}
      preferred={choices.default}
      value={picked ?? model}
      hint={withoutDevices(choices, isShared)}
      onOpen={onOpen}
      onChange={onChange}
    />
  );

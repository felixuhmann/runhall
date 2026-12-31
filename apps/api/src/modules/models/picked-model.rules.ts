import { deviceModelOf } from "../devices/devices.rules.ts";

export interface PickedModel {
  connectionId: string;
  model: string;
}

/** What the test of a model found out. */
export interface TestedModel {
  name: string;
  contextWindow: number | null;
  reportsCost: boolean;
  readsPictures: boolean;
}

export type ThreadModel = PickedModel | ReturnType<typeof deviceModelOf>;

/** Both columns are null once the model was removed. */
export const pickedModel = ({
  connectionId,
  model,
}: {
  connectionId: string | null;
  model: string | null;
}): PickedModel | null => (connectionId && model ? { connectionId, model } : null);

/** The same for a thread, which can also run on a device of its person. */
export const threadModel = ({
  deviceId,
  harness,
  ...picked
}: {
  connectionId: string | null;
  deviceId: string | null;
  harness: string | null;
  model: string | null;
}): ThreadModel | null =>
  deviceId && picked.model
    ? deviceModelOf({ deviceId, harness, model: picked.model })
    : pickedModel(picked);

export const modelColumns = (picked: ThreadModel) => ({
  connectionId: null,
  deviceId: null,
  harness: null,
  ...picked,
});

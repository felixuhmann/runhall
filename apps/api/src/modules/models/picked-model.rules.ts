import { z } from "zod";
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

/** How Prisma reports a write that points at a row that is not there. */
const foreignKeyMissing = z.object({ code: z.literal("P2003") });

/** Null when the model or the device was removed after the caller found it. PostgreSQL then ends the transaction. */
export async function unlessModelRemoved<T>(write: Promise<T>): Promise<T | null> {
  try {
    return await write;
  } catch (error) {
    if (foreignKeyMissing.safeParse(error).success) {
      return null;
    }
    throw error;
  }
}

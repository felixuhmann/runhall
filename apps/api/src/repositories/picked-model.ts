import { z } from "zod";

export interface PickedModel {
  connectionId: string;
  model: string;
}

/** Both columns are null once the model was removed. */
export const pickedModel = ({
  connectionId,
  model,
}: {
  connectionId: string | null;
  model: string | null;
}): PickedModel | null => (connectionId && model ? { connectionId, model } : null);

/** How Prisma reports a write that points at a row that is not there. */
const foreignKeyMissing = z.object({ code: z.literal("P2003") });

/** Null when the model was removed after the caller found it. PostgreSQL then ends the transaction. */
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

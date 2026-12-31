import { z } from "zod";
import { id } from "../primitives.ts";

/** `name` is the one it has in its thread, where no two files share one. */
export const threadFile = z.object({ id, name: z.string(), size: z.int() });

/** What someone sent with their words. */
export const files = z.array(threadFile);

/** Bytes of one file, uploaded or attached by an agent. */
export const FILE_SIZE_LIMIT = 25_000_000;
/** Files that one message can bring. */
export const FILE_LIMIT = 10;

/** The files that go with a message, uploaded before. */
export const sentFileIds = z
  .array(id)
  .overwrite((ids) => [...new Set(ids)])
  .max(FILE_LIMIT);

/** The header that carries the name of an uploaded file, percent-encoded. */
export const FILE_NAME_HEADER = "x-file-name";

export type ThreadFile = z.infer<typeof threadFile>;

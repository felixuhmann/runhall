import { z } from "zod";
import { id } from "../primitives.ts";

/** What every list keeps under a name. `revision` counts how often the settings were saved. */
export const savedViewOf = <Kind extends string, Settings extends z.ZodType>(
  kind: Kind,
  settings: Settings,
) =>
  z.object({
    kind: z.literal(kind),
    id,
    name: z.string().trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer."),
    settings,
    revision: z.int().positive(),
  });

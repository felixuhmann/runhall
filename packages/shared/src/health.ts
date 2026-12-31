import { z } from "zod";
import type { Contracts } from "./endpoint.ts";
import { instant } from "./primitives.ts";

export const health = {
  /** For whoever watches the installation. A worker looks at the clock every ten seconds. */
  read: {
    method: "GET",
    path: "/api/health",
    response: z.object({ clockAt: instant.nullable() }),
  },
} as const satisfies Contracts;

import { z } from "zod";
import { accounts } from "./accounts/endpoints.ts";
import { agentsEndpoints } from "./agents/endpoints.ts";
import { computersEndpoints } from "./computers/endpoints.ts";
import { connectionsEndpoints } from "./connections/endpoints.ts";
import { companies, contacts, customers } from "./customers/endpoints.ts";
import { deals } from "./deals/endpoints.ts";
import { devicesEndpoints } from "./devices/endpoints.ts";
import { nothing } from "./endpoint.ts";
import type { Endpoints } from "./endpoint.ts";
import { files } from "./files/endpoints.ts";
import { inboxEndpoints } from "./inbox/endpoints.ts";
import { issues, labels } from "./issues/endpoints.ts";
import { learningEndpoints } from "./learning/endpoints.ts";
import { modelsEndpoints } from "./models/endpoints.ts";
import { pagesEndpoints } from "./pages/endpoints.ts";
import { instant } from "./primitives.ts";
import { projects, objectives } from "./projects/endpoints.ts";
import { routinesEndpoints } from "./routines/endpoints.ts";
import { runsEndpoints } from "./runs/endpoints.ts";
import { salesActivity } from "./sales-activity/endpoints.ts";
import { salesFields } from "./sales-fields/endpoints.ts";
import { salesImports } from "./sales-import/endpoints.ts";
import { search } from "./search/endpoints.ts";
import { skillsEndpoints } from "./skills/endpoints.ts";
import { threadsEndpoints } from "./threads/endpoints.ts";
import { toolsEndpoints } from "./tools/endpoints.ts";
import { views } from "./views/endpoints.ts";
import { workspacesEndpoints } from "./workspaces/endpoints.ts";

export { countingNumber } from "./endpoint.ts";
export type { Contract, PathParam } from "./endpoint.ts";

/** What the server registers and the browser calls, by what it is about. */
export const api = {
  accounts,
  companies,
  contacts,
  customers,
  deals,
  files,
  issues,
  labels,
  objectives,
  projects,
  salesActivity,
  salesFields,
  salesImports,
  search,
  views,
} as const;

/**
 * The browser API. The server registers these and the client calls them, so neither spells a path or
 * a payload twice. Every workspace request names its workspace in the path.
 */
export const endpoints = {
  ...agentsEndpoints,
  ...computersEndpoints,
  ...connectionsEndpoints,
  ...devicesEndpoints,
  ...inboxEndpoints,
  ...learningEndpoints,
  ...modelsEndpoints,
  ...pagesEndpoints,
  ...routinesEndpoints,
  ...runsEndpoints,
  ...skillsEndpoints,
  ...threadsEndpoints,
  ...toolsEndpoints,
  ...workspacesEndpoints,
  /** For whoever watches the installation. A worker looks at the clock every ten seconds. */
  health: {
    method: "GET",
    path: "/api/health",
    input: nothing,
    output: z.object({ clockAt: instant.nullable() }),
  },
} as const satisfies Endpoints;

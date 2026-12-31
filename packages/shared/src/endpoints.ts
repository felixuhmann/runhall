import { accounts } from "./accounts/endpoints.ts";
import { agents } from "./agents/endpoints.ts";
import { computers, desktops } from "./computers/endpoints.ts";
import { toolServers } from "./connections/endpoints.ts";
import { companies, contacts, customers } from "./customers/endpoints.ts";
import { deals } from "./deals/endpoints.ts";
import { devices } from "./devices/endpoints.ts";
import { files } from "./files/endpoints.ts";
import { health } from "./health.ts";
import { inbox } from "./inbox/endpoints.ts";
import { issues, labels } from "./issues/endpoints.ts";
import { learning, recordings } from "./learning/endpoints.ts";
import { models, spending } from "./models/endpoints.ts";
import { pages } from "./pages/endpoints.ts";
import { projects, objectives } from "./projects/endpoints.ts";
import { routines } from "./routines/endpoints.ts";
import { requests, runs, tasks, commands } from "./runs/endpoints.ts";
import { salesActivity } from "./sales-activity/endpoints.ts";
import { salesFields } from "./sales-fields/endpoints.ts";
import { salesImports } from "./sales-import/endpoints.ts";
import { search } from "./search/endpoints.ts";
import { plugins, skills } from "./skills/endpoints.ts";
import { threads, conversations } from "./threads/endpoints.ts";
import { agentTools } from "./tools/endpoints.ts";
import { views } from "./views/endpoints.ts";
import { workspaces, people } from "./workspaces/endpoints.ts";

export { countingNumber } from "./endpoint.ts";
export type { Answering, Contract, PathParam } from "./endpoint.ts";

/**
 * The browser API, by what it is about. The server registers these and the client calls them, so neither
 * spells a path or a payload twice. Every workspace request names its workspace in the path.
 */
export const api = {
  accounts,
  agentTools,
  agents,
  commands,
  companies,
  computers,
  contacts,
  conversations,
  customers,
  deals,
  desktops,
  devices,
  files,
  health,
  inbox,
  issues,
  labels,
  learning,
  models,
  objectives,
  pages,
  people,
  plugins,
  projects,
  recordings,
  requests,
  routines,
  runs,
  salesActivity,
  salesFields,
  salesImports,
  search,
  skills,
  spending,
  tasks,
  threads,
  toolServers,
  views,
  workspaces,
} as const;

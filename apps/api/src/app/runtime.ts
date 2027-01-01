import type { HarnessName } from "@company/shared";
import type { guardedFetch } from "guarded-fetch";
import type { Database } from "../database/database.ts";
import type { Auth } from "../modules/accounts/auth.service.ts";
import type { ComputerOptions } from "../modules/computers/docker.rules.ts";
import type { ModelFetch } from "../modules/models/endpoint.client.ts";
import type { openPrices } from "../modules/models/prices.client.ts";
import type { RUN_LIMITS } from "../modules/runs/limits.rules.ts";
// oxlint-disable-next-line import/no-cycle -- The runtime lists the tools, and a tool gets the runtime.
import type { AgentTools } from "../modules/tools/tool.ts";
import type { Docker } from "../platform/docker.ts";
import type { Embed } from "../platform/embedder.ts";
import type { Mailer } from "../platform/mail.ts";

export interface Runtime {
  database: Database;
  auth: Auth;
  mailer: Mailer;
  embed: Embed;
  baseUrl: string;
  encryptionSecret: string;
  modelFetch: ModelFetch;
  toolFetch: ModelFetch;
  testToolOrigins: Array<string>;
  harnesses: Array<HarnessName>;
  tools: AgentTools;
  limits: typeof RUN_LIMITS;
  /** Downloads repositories. It reaches nothing but GitHub. */
  gitHub: typeof guardedFetch;
  prices: ReturnType<typeof openPrices>;
  privateModelOrigins: Array<string>;
  computers: ComputerOptions | null;
  /** Null in the API, and in a worker of an installation without Docker. */
  docker: Docker | null;
}

/** The signed-in person, as the current session states them. */
export interface Actor {
  id: string;
  name: string;
  email: string;
}

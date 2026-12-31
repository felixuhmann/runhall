import type { HarnessName } from "@company/shared";
import { guardedFetch } from "guarded-fetch";
import type { ComputerOptions } from "../modules/computers/receipts.text.ts";
import { RUN_LIMITS } from "../modules/runs/limits.rules.ts";
import { openDatabase } from "../database/database.ts";
import type { Database } from "../database/database.ts";
import { createAuth } from "../modules/accounts/auth.service.ts";
import type { Auth } from "../modules/accounts/auth.service.ts";
import { logFailure } from "../platform/failure-log.ts";
import type { Docker } from "../modules/computers/host.service.ts";
import type { Mailer } from "../platform/mail.ts";
import { createModelFetch } from "../modules/models/endpoint.client.ts";
import type { ModelFetch } from "../modules/models/endpoint.client.ts";
import type { Embed } from "../modules/search/passages.service.ts";
import { openPrices } from "../modules/models/prices.client.ts";

export interface RuntimeOptions {
  /** The public origin, without a trailing slash. */
  baseUrl: string;
  databaseUrl: string;
  authSecret: string;
  encryptionSecret: string;
  /** Exact origins that model connections may use although they are private or without TLS. */
  privateModelOrigins: Array<string>;
  /** Only the test harness may trust a local MCP fixture. */
  testToolOrigins?: Array<string>;
  /** What this installation runs on devices of people. */
  harnesses: Array<HarnessName>;
  mailer: Mailer;
  /** The model for search. It runs in this process, so no text leaves the server. */
  embed: Embed;
  /** Limits sign-in, sign-up and reset attempts per client address, and emails per sender. */
  rateLimit: boolean;
  /** The least milliseconds an answer takes that could otherwise reveal an account by its speed. */
  answerDelay?: number;
  limits?: Partial<typeof RUN_LIMITS>;
  /** Tests set it to answer in place of GitHub. */
  gitHubMirror?: string | undefined;
  /** Null when this installation has no Docker. Then no agent has a computer. */
  computers: ComputerOptions | null;
}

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

/** Sends what would go to GitHub to another server. */
const mirrored =
  (origin: string): typeof guardedFetch =>
  (url, options) =>
    fetch(
      new URL(new URL(url).pathname, origin),
      options?.signal ? { signal: options.signal } : {},
    );

export function createRuntime(options: RuntimeOptions): Runtime {
  const { baseUrl, embed, encryptionSecret, mailer, privateModelOrigins, computers } = options;
  const database = openDatabase(options.databaseUrl, (error) => {
    logFailure("The queue of runs failed", error);
  });
  const auth = createAuth({
    database,
    mailer,
    baseUrl,
    secret: options.authSecret,
    rateLimit: options.rateLimit,
    answerDelay: options.answerDelay,
  });
  const modelFetch = createModelFetch(privateModelOrigins);
  const limits = { ...RUN_LIMITS, ...options.limits };
  const gitHub = options.gitHubMirror ? mirrored(options.gitHubMirror) : guardedFetch;
  return {
    database,
    auth,
    mailer,
    embed,
    baseUrl,
    encryptionSecret,
    modelFetch,
    toolFetch: createModelFetch(options.testToolOrigins ?? []),
    testToolOrigins: options.testToolOrigins ?? [],
    harnesses: options.harnesses,
    limits,
    gitHub,
    prices: openPrices(gitHub),
    privateModelOrigins,
    computers,
    docker: null,
  };
}

export async function closeRuntime({ database, modelFetch, toolFetch }: Runtime) {
  await Promise.all([database.close(), modelFetch.close(), toolFetch.close()]);
}

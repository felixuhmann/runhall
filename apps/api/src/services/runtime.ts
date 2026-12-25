import { MODEL_TIMES } from "../domain/limits.ts";
import { openDatabase } from "../repositories/database.ts";
import type { Database } from "../repositories/database.ts";
import { createAuth } from "./auth.ts";
import type { Auth } from "./auth.ts";
import { logFailure } from "./failure-log.ts";
import type { Mailer } from "./mail.ts";
import { createModelFetch } from "./model-endpoint.ts";
import type { ModelFetch } from "./model-endpoint.ts";

export interface RuntimeOptions {
  /** The public origin, without a trailing slash. */
  baseUrl: string;
  databaseUrl: string;
  authSecret: string;
  encryptionSecret: string;
  /** Exact origins that model connections may use although they are private or without TLS. */
  privateModelOrigins: Array<string>;
  mailer: Mailer;
  /** Limits sign-in, sign-up and reset attempts per client address, and emails per sender. */
  rateLimit: boolean;
  /** The least milliseconds an answer takes that could otherwise reveal an account by its speed. */
  answerDelay?: number;
  modelTimes?: Partial<typeof MODEL_TIMES>;
}

export interface Runtime {
  database: Database;
  auth: Auth;
  mailer: Mailer;
  baseUrl: string;
  encryptionSecret: string;
  modelFetch: ModelFetch;
  modelTimes: typeof MODEL_TIMES;
  privateModelOrigins: Array<string>;
}

/** The signed-in person, as the current session states them. */
export interface Actor {
  id: string;
  name: string;
  email: string;
}

export function createRuntime(options: RuntimeOptions): Runtime {
  const { baseUrl, encryptionSecret, mailer, privateModelOrigins } = options;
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
  const modelTimes = { ...MODEL_TIMES, ...options.modelTimes };
  return {
    database,
    auth,
    mailer,
    baseUrl,
    encryptionSecret,
    modelFetch,
    modelTimes,
    privateModelOrigins,
  };
}

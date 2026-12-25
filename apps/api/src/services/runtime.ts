import { openDatabase } from "../repositories/database.ts";
import type { Database } from "../repositories/database.ts";
import { createAuth } from "./auth.ts";
import type { Auth } from "./auth.ts";
import type { Mailer } from "./mail.ts";

export interface RuntimeOptions {
  /** The public origin, without a trailing slash. */
  baseUrl: string;
  databaseUrl: string;
  authSecret: string;
  mailer: Mailer;
  /** Limits sign-in, sign-up and reset attempts per client address, and emails per sender. */
  rateLimit: boolean;
  /** The least milliseconds an answer takes that could otherwise reveal an account by its speed. */
  answerDelay?: number;
}

export interface Runtime {
  database: Database;
  auth: Auth;
  mailer: Mailer;
  baseUrl: string;
}

/** The signed-in person, as the current session states them. */
export interface Actor {
  id: string;
  name: string;
  email: string;
}

export function createRuntime(options: RuntimeOptions): Runtime {
  const { baseUrl, mailer } = options;
  const database = openDatabase(options.databaseUrl);
  const auth = createAuth({
    database,
    mailer,
    baseUrl,
    secret: options.authSecret,
    rateLimit: options.rateLimit,
    answerDelay: options.answerDelay,
  });
  return { database, auth, mailer, baseUrl };
}

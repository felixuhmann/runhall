import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { open, rm } from "node:fs/promises";
import { resolve } from "node:path";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { readDevice } from "./folder.ts";
import type { Host } from "./host.ts";

export type ChatGptEndpoints = Host["chatGpt"];

/** An access token has to work at least this long when a turn begins. It lasts an hour. */
const SPARE_MS = 5 * 60_000;
const REQUEST_MS = 30_000;

const tokens = z.object({
  access: z.string(),
  refresh: z.string(),
  expiresAt: z.number(),
  /** Whoever got the access token as it is now. Asking again means that OpenAI refused it. */
  givenTo: z.array(z.string()),
});
const login = z.object({
  /** Tells OpenAI which computer this is. It never changes. */
  hostId: z.string(),
  /** Where the person signed in. */
  auth: z.string(),
  /** This Runhall at OpenAI, from the first sign-in on, and whose it is. */
  client: z.object({ id: z.string(), subject: z.string() }).nullable(),
  /** The ID token of the last sign-in, which names the account. */
  idToken: z.string().nullable(),
  /**
   * The accounts that used their plan here before, by their subject, and when each one agreed to work
   * in the background. Null once that was switched off.
   */
  accounts: z.record(z.string(), z.object({ consentedAt: z.string().nullable() })),
  /** Whether the last sign-in or renewal came without the plan. ChatGPT asks again only then. */
  isPlanOff: z.boolean(),
  tokens: tokens.nullable(),
});
export type ChatGptLogin = z.infer<typeof login>;

/** What the token endpoint of OpenAI answers. */
export const granted = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
  id_token: z.string().optional(),
  scope: z.string().optional(),
});
export const tokensOf = (given: z.infer<typeof granted>): z.infer<typeof tokens> => ({
  access: given.access_token,
  refresh: given.refresh_token,
  expiresAt: Date.now() + given.expires_in * 1000,
  givenTo: [],
});
/** What lets Runhall use the plan. A person can sign in and still leave it out. */
export const PLAN_SCOPE = "chatgpt.tokens.use.direct";
export const hasPlan = (scope: string) => scope.split(" ").includes(PLAN_SCOPE);
export const RESOURCE = "https://api.openai.com/v1";

const FILE = "chatgpt.sqlite";
/** The login of a device, with the file that SQLite makes while it writes. */
export const loginFilesIn = (folder: string) =>
  [FILE, FILE + "-journal"].map((name) => resolve(folder, name));
const hasLogin = (folder: string) => existsSync(resolve(folder, FILE));

const codeOf = (error: unknown) =>
  // The rest of the number only says more about the same.
  error instanceof Error && "errcode" in error ? Number(error.errcode) & 0xff : null;
const isBusy = (error: unknown) => codeOf(error) === 5;
/** What is there is no database, or not a whole one. */
const isBroken = (error: unknown) => [11, 26].includes(codeOf(error) ?? 0);

type Row = Record<string, SQLOutputValue> | undefined;
const textIn = (row: Row) => z.string().parse(row?.value);
/** Null also for one that nobody can read, such as of another version. The next sign-in replaces it. */
function loginIn(row: Row): ChatGptLogin | null {
  try {
    return row ? login.parse(JSON.parse(textIn(row))) : null;
  } catch {
    return null;
  }
}

async function untilFree(database: DatabaseSync, sql: string) {
  for (;;) {
    try {
      database.exec(sql);
      return;
    } catch (error) {
      if (!isBusy(error)) {
        throw error;
      }
    }
    await sleep(25);
  }
}

/** Waits until nobody else has the login. From then on nobody else gets it before this is closed. */
async function openLogin(file: string) {
  // Only now, because it is newer than the oldest Node that can say what is wrong.
  const { DatabaseSync: Database } = await import("node:sqlite");
  await (await open(file, "a", 0o600)).close();
  const database = new Database(file, { timeout: 0 });
  try {
    await untilFree(database, "BEGIN IMMEDIATE");
    // An old token must not stay in a part of the file that nothing uses.
    database.exec("PRAGMA secure_delete = ON");
    database.exec("CREATE TABLE IF NOT EXISTS login (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
    return { database, now: loginIn(database.prepare("SELECT value FROM login").get()) };
  } catch (error) {
    database.close();
    throw error;
  }
}

/**
 * Reads the login and saves what `work` makes of it, with nobody else in between. The runner, Codex
 * and the sign-in are processes of their own, and each refresh token works once. SQLite lets go of
 * the lock when one of them dies.
 */
export async function changeLogin<T>(
  folder: string,
  work: (now: ChatGptLogin | null) => Promise<{ next: ChatGptLogin | null; result: T }>,
): Promise<T> {
  const file = resolve(folder, FILE);
  const { database, now } = await openLogin(file).catch(async (error: unknown) => {
    if (!isBroken(error)) {
      throw error;
    }
    // Nothing can read it any more, and it would be in the way of the next sign-in.
    await Promise.all(loginFilesIn(folder).map((it) => rm(it, { force: true })));
    return openLogin(file);
  });
  try {
    const { next, result } = await work(now);
    database
      .prepare("INSERT OR REPLACE INTO login (id, value) SELECT 1, ? WHERE ?1 IS NOT NULL")
      .run(next && JSON.stringify(next));
    // Someone who only looks can hold it for a moment.
    await untilFree(database, "COMMIT");
    return result;
  } finally {
    database.close();
  }
}

/** All in a login that nobody can read which could be a token. */
const tokensLike = (text: string) => text.match(/[^\s"\\]{16,}/gu) ?? [];

/**
 * The key of the device and the login, as they are now. Reads without the lock, so that Claude Code
 * never waits for a sign-out, and waits for nothing, so that nothing can come in between.
 */
export function signInsIn(folder: string): Array<string> {
  const key = readDevice(folder)?.key ?? "";
  if (!hasLogin(folder)) {
    return [key];
  }
  const { DatabaseSync: Database } = process.getBuiltinModule("node:sqlite");
  const database = new Database(resolve(folder, FILE), { timeout: 5000 });
  try {
    const isThere = database.prepare("SELECT 1 FROM sqlite_master WHERE name = 'login'").get();
    const row = isThere && database.prepare("SELECT value FROM login").get();
    if (!row) {
      return [key];
    }
    const now = loginIn(row);
    return now
      ? [key, now.idToken ?? "", now.tokens?.access ?? "", now.tokens?.refresh ?? ""]
      : [key, ...tokensLike(textIn(row))];
  } catch (error) {
    if (isBroken(error)) {
      return [key];
    }
    throw error;
  } finally {
    database.close();
  }
}

/** Whose plan this may use, also in the background. It says nothing about the person. */
const accountOf = (now: ChatGptLogin | null) => {
  const subject = now?.tokens && now.client?.subject;
  return subject && now.accounts[subject]?.consentedAt
    ? createHash("sha256").update(subject).digest("hex").slice(0, 16)
    : null;
};
/** The account that is signed in now, or null. Waits for a sign-out that has begun. */
export const accountIn = async (folder: string): Promise<string | null> =>
  hasLogin(folder)
    ? changeLogin(folder, (now) => Promise.resolve({ next: now, result: accountOf(now) }))
    : null;

export const post = (url: string, form: Record<string, string>) =>
  fetch(url, {
    method: "POST",
    body: new URLSearchParams(form),
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_MS),
  });

const refusal = z.object({ error: z.string() });
/** OpenAI does not take this login any more. Anything else can work later. */
const isRefused = ({ status }: Response) =>
  status >= 400 && status < 500 && status !== 408 && status !== 429;

/**
 * An access token for a turn, or null when its account is not signed in any more. The first call of a turn gets the one
 * that is there. A second one says that OpenAI refused it, so it gets another. Throws when OpenAI
 * cannot be reached.
 */
export async function tokenFor(
  folder: string,
  turn: string,
  account: string,
): Promise<string | null> {
  if (!hasLogin(folder)) {
    return null;
  }
  return changeLogin(folder, async (now) => {
    const had = now?.tokens;
    if (!now?.client || !had || accountOf(now) !== account) {
      return { next: now, result: null };
    }
    if (!had.givenTo.includes(turn) && had.expiresAt - Date.now() > SPARE_MS) {
      const givenTo = [...had.givenTo, turn];
      return { next: { ...now, tokens: { ...had, givenTo } }, result: had.access };
    }
    const answer = await post(now.auth + "/api/accounts/oauth/token", {
      grant_type: "refresh_token",
      client_id: now.client.id,
      refresh_token: had.refresh,
      resource: RESOURCE,
    });
    if (isRefused(answer)) {
      const { data } = refusal.safeParse(await answer.json().catch(() => null));
      // Without its client, the next sign-in begins from the start.
      const client = data?.error === "invalid_client" ? null : now.client;
      return { next: { ...now, client, tokens: null }, result: null };
    }
    if (!answer.ok) {
      throw new Error("OpenAI did not renew the sign-in: " + String(answer.status));
    }
    const given = granted.parse(await answer.json());
    // An answer that names no scopes means that they are the same as before (RFC 6749, 5.1).
    if (given.scope !== undefined && !hasPlan(given.scope)) {
      return { next: { ...now, isPlanOff: true, tokens: null }, result: null };
    }
    const next = tokensOf(given);
    return { next: { ...now, tokens: { ...next, givenTo: [turn] } }, result: next.access };
  });
}

const discovery = z.object({ revocation_endpoint: z.string() });

/** Takes the login off this computer. Returns false when OpenAI did not confirm that it is over. */
export async function signOut(folder: string): Promise<boolean> {
  if (!hasLogin(folder)) {
    return true;
  }
  return changeLogin(folder, async (now) => {
    const next = now && { ...now, tokens: null, idToken: null };
    if (!now?.client || !now.tokens) {
      return { next, result: true };
    }
    const { client, tokens: had } = now;
    const isConfirmed = await fetch(now.auth + "/.well-known/openid-configuration", {
      signal: AbortSignal.timeout(REQUEST_MS),
    })
      .then(async (answer) => discovery.parse(await answer.json()))
      .then(({ revocation_endpoint: endpoint }) =>
        post(endpoint, {
          token: had.refresh,
          token_type_hint: "refresh_token",
          client_id: client.id,
        }),
      )
      .then(
        ({ ok }) => ok,
        () => false,
      );
    return { next, result: isConfirmed };
  });
}

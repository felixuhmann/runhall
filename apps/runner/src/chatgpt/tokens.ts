import { z } from "zod";
import type { Host } from "../system/host.ts";
import { accountOf, changeLogin, hasLogin } from "./login.ts";
import type { ChatGptLogin } from "./login.ts";

export type ChatGptEndpoints = Host["chatGpt"];

/** An access token has to work at least this long when a turn begins. It lasts an hour. */
const SPARE_MS = 5 * 60_000;
const REQUEST_MS = 30_000;
/**
 * How long `tokenFor` may take in a process of its own: another one has the login for a request, then
 * this one renews it, with time to start and to save. Whoever is stopped during a renewal can lose the
 * new token, and the old one is used up.
 */
export const TOKEN_MS = 2 * REQUEST_MS + 10_000;

/** What the token endpoint of OpenAI answers. */
export const granted = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
  id_token: z.string().optional(),
  scope: z.string().optional(),
});
export const tokensOf = (given: z.infer<typeof granted>): NonNullable<ChatGptLogin["tokens"]> => ({
  access: given.access_token,
  refresh: given.refresh_token,
  expiresAt: Date.now() + given.expires_in * 1000,
  givenTo: [],
});
/** What lets Runhall use the plan. A person can sign in and still leave it out. */
export const PLAN_SCOPE = "chatgpt.tokens.use.direct";
export const hasPlan = (scope: string) => scope.split(" ").includes(PLAN_SCOPE);
export const RESOURCE = "https://api.openai.com/v1";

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

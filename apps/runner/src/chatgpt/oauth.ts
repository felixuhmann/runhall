import { createHash, randomBytes, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import { z } from "zod";
import { SIGNED } from "../device/folder.ts";
import { changeLogin } from "./login.ts";
import type { ChatGptLogin } from "./login.ts";
import { granted, hasPlan, PLAN_SCOPE, post, RESOURCE, signOut, tokensOf } from "./tokens.ts";

/** The ID of an app that OpenAI does not know yet. */
const NEW_CLIENT = "dynamic_agent_client";
const NOT_OURS = "The answer of ChatGPT was not for this sign-in.";

const claims = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  sub: z.string(),
  exp: z.number(),
  nonce: z.string().nullish(),
  email: z.string().optional(),
});
const jwtHead = z.object({ alg: z.literal("RS256"), kid: z.string() });
const jwks = z.object({ keys: z.array(z.looseObject({ kid: z.string() })) });
const fresh = () => randomBytes(32).toString("base64url");

/** Whose ID token this is. OpenAI has to have signed it for this client and this sign-in. */
async function subjectOf(
  token: string,
  { auth, clientId, nonce }: Record<"auth" | "clientId" | "nonce", string>,
) {
  const answer = await fetch(auth + "/.well-known/jwks.json", { redirect: "error" });
  const offered: unknown = await answer.json();
  try {
    // jose takes more than these schemas do, such as a token that does not name its key.
    const { alg, kid } = jwtHead.parse(decodeProtectedHeader(token));
    const key = jwks.parse(offered).keys.find((it) => it.kid === kid);
    const { payload } = await jwtVerify(token, await importJWK(key ?? {}, alg), {
      algorithms: [alg],
      issuer: auth,
      audience: clientId,
    });
    const said = claims.parse(payload);
    if (said.nonce === nonce) {
      return said.sub;
    }
  } catch {
    // It says no more than that.
  }
  throw new Error(NOT_OURS);
}

export const emailIn = (login: ChatGptLogin) =>
  login.idToken ? claims.parse(decodeJwt(login.idToken)).email : undefined;
/** When the account that was here last agreed to work in the background. */
export const consentIn = (login: ChatGptLogin | null) =>
  (login?.client && login.accounts[login.client.subject]?.consentedAt) ?? null;

/** The sign-in under way. */
interface Begun {
  state: string;
  nonce: string;
  verifier: string;
  login: ChatGptLogin;
  consentedAt: string;
}

/** Where OpenAI asks the person. */
function askAt(auth: string, redirectUri: string, { state, nonce, verifier, login }: Begun) {
  const { client, hostId, idToken, isPlanOff } = login;
  const to = new URL(auth + "/api/accounts/authorize");
  to.search = new URLSearchParams({
    client_id: client?.id ?? NEW_CLIENT,
    ...(!client && { agent_name_hint: "Runhall" }),
    // Otherwise it would sign in without the plan again, and not ask.
    ...(client && isPlanOff && { prompt: "consent" }),
    ...(idToken && { id_token_hint: idToken }),
    ext_agent_host_id: hostId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`,
    resource: RESOURCE,
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return to.href;
}

/** The code and the client that ChatGPT sent back. */
function codeIn(given: URLSearchParams, known: ChatGptLogin["client"]) {
  const code = given.get("code");
  if (!code) {
    throw new Error(
      given.get("error") === "access_denied"
        ? "You did not allow it, so nothing changed."
        : "ChatGPT did not sign you in. Try again.",
    );
  }
  const clientId = given.get("client_id") ?? known?.id;
  if (!clientId || (known && clientId !== known.id)) {
    throw new Error(NOT_OURS);
  }
  return { code, clientId };
}

/** The sign-in of the device in `folder`. `redirectUri` is where ChatGPT sends the person back to. */
export function openSignIn(folder: string, auth: string, redirectUri: () => string) {
  const save = (next: ChatGptLogin) =>
    changeLogin(folder, () => Promise.resolve({ next, result: null }));
  const look = () => changeLogin(folder, (now) => Promise.resolve({ next: now, result: now }));
  let begun: Begun | null = null;

  /** The address where the person signs in. */
  async function start(hasAgreed: boolean) {
    const now = await look();
    const consentedAt = hasAgreed ? new Date().toISOString() : consentIn(now);
    if (!consentedAt) {
      throw new Error("Runhall needs the box, because its work goes on while you are away.");
    }
    const login: ChatGptLogin = {
      hostId: now?.hostId ?? "urn:uuid:" + randomUUID(),
      auth,
      client: now?.client ?? null,
      idToken: now?.idToken ?? null,
      accounts: now?.accounts ?? {},
      isPlanOff: now?.isPlanOff ?? false,
      tokens: null,
    };
    // OpenAI has to see the same one after a sign-in that broke off.
    await changeLogin(folder, (last) => Promise.resolve({ next: last ?? login, result: null }));
    begun = { state: fresh(), nonce: fresh(), verifier: fresh(), login, consentedAt };
    return askAt(auth, redirectUri(), begun);
  }

  /** The sign-in that ChatGPT answers, once. Null when nobody asked for this answer. */
  function take(state: string | null) {
    const sent = begun;
    if (!sent || state !== sent.state) {
      return null;
    }
    begun = null;
    return sent;
  }

  async function exchange(sent: Begun, code: string, clientId: string) {
    const answer = await post(auth + "/api/accounts/oauth/token", {
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: sent.verifier,
      redirect_uri: redirectUri(),
      resource: RESOURCE,
    });
    if (!answer.ok) {
      throw new Error("ChatGPT did not sign you in. Try again.");
    }
    return granted.parse(await answer.json());
  }

  /** Takes what ChatGPT sent back for `sent`. Returns whether this account is new here. */
  async function finish(sent: Begun, given: URLSearchParams) {
    const { client: known, accounts } = sent.login;
    const { code, clientId } = codeIn(given, known);
    const tokens = await exchange(sent, code, clientId);
    const idToken = z.string().parse(tokens.id_token);
    const subject = await subjectOf(idToken, { auth, clientId, nonce: sent.nonce });
    if (known && known.subject !== subject) {
      await save({ ...sent.login, client: null, idToken: null });
      throw new Error(
        "That is another ChatGPT account than before. To change to it, continue again.",
      );
    }
    const mayUsePlan = hasPlan(tokens.scope ?? "");
    const { consentedAt } = sent;
    await save({
      ...sent.login,
      client: { id: clientId, subject },
      idToken,
      accounts: mayUsePlan ? { ...accounts, [subject]: { consentedAt } } : accounts,
      isPlanOff: !mayUsePlan,
      tokens: mayUsePlan ? tokensOf(tokens) : null,
    });
    if (!mayUsePlan) {
      throw new Error(
        "You signed in, but did not allow Runhall to use your ChatGPT plan. Codex needs that.",
      );
    }
    await writeFile(resolve(folder, SIGNED), "");
    return !accounts[subject];
  }

  /** Signs out. Returns whether ChatGPT confirmed it. */
  async function leave() {
    const isConfirmed = await signOut(folder);
    await writeFile(resolve(folder, SIGNED), "");
    return isConfirmed;
  }

  /** Takes back the consent of the account that was here last, and signs it out. */
  async function switchOff() {
    await changeLogin(folder, (now) => {
      const { client, accounts } = now ?? {};
      const next = now &&
        client && {
          ...now,
          accounts: { ...accounts, [client.subject]: { consentedAt: null } },
        };
      return Promise.resolve({ next: next ?? now, result: null });
    });
    return leave();
  }

  return { look, start, take, finish, leave, switchOff };
}

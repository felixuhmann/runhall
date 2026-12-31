import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import {
  isSafeIpAddress,
  assertUrlIsSafeToFetch,
  readBodyAsJson,
  isGuardedFetchError,
} from "guarded-fetch";
import { z } from "zod";
import { Problem } from "../../platform/problem.ts";
import type { ModelFetch } from "../models/endpoint.client.ts";
import { callbackPath } from "./connections.rules.ts";
import { scopeList, value } from "./oauth.schemas.ts";
import type { Registration } from "./oauth.schemas.ts";

/** The way to servers of others. Tests let it reach origins that are not public. */
interface ToolWeb {
  toolFetch: ModelFetch;
  testToolOrigins: Array<string>;
}

const down = () => new Problem("server_unavailable");
const missing = () => new Problem("sign_in_failed");
export const digest = (text: string) => createHash("sha256").update(text).digest("base64url");
const random = () => randomBytes(32).toString("base64url");

/** A preview must not contact a plugin's hosts, even for DNS. */
export function addressOf({ testToolOrigins }: Pick<ToolWeb, "testToolOrigins">, address: string) {
  const url = new URL(address);
  if (url.username || url.password || url.search || url.hash) {
    throw missing();
  }
  const host = url.hostname.replaceAll(/^\[|\]$/gu, "");
  if (
    !testToolOrigins.includes(url.origin) &&
    (url.protocol !== "https:" || (isIP(host) && !isSafeIpAddress(host)))
  ) {
    throw missing();
  }
  return url;
}
export async function safeAddress(web: Pick<ToolWeb, "testToolOrigins">, address: string) {
  const url = addressOf(web, address);
  if (!web.testToolOrigins.includes(url.origin)) {
    await assertUrlIsSafeToFetch(url.href, { httpsOnly: true });
  }
  return url;
}

async function request(web: ToolWeb, address: string, init: RequestInit = {}) {
  const url = await safeAddress(web, address).catch(() => {
    throw down();
  });
  try {
    const response = await web.toolFetch(url, {
      ...init,
      signal: AbortSignal.timeout(init.body ? 15_000 : 10_000),
    });
    if (response.status >= 500 || response.status === 429 || response.status === 408) {
      await response.body?.cancel();
      throw down();
    }
    return response;
  } catch (error) {
    const cause = error instanceof TypeError ? error.cause : error;
    if (
      isGuardedFetchError(cause) ||
      (cause instanceof Error &&
        "code" in cause &&
        [
          "ENOTFOUND",
          "EAI_AGAIN",
          "ECONNREFUSED",
          "ENETUNREACH",
          "EHOSTUNREACH",
          "UND_ERR_CONNECT_TIMEOUT",
        ].includes(String(cause.code)))
    ) {
      throw down();
    }
    throw error;
  }
}

async function json(response: Response) {
  if (!response.ok) {
    await response.body?.cancel();
    throw missing();
  }
  return readBodyAsJson(response, { maxResponseBytes: 256 * 1024 });
}

async function metadata(web: ToolWeb, urls: Array<string>) {
  for (const url of new Set(urls)) {
    const response = await request(web, url);
    if (response.status !== 404) {
      return json(response);
    }
    await response.body?.cancel();
  }
  return null;
}

export function requestedScopes(challenge: string) {
  const request = /\bscope="([^"]+)"/iu.exec(challenge)?.[1];
  return scopeList.safeParse(request?.split(" ").filter(Boolean)).data;
}

/** Where people sign in for a server. Null when the server does not say, so that it needs a key. */
async function findProvider(web: ToolWeb, address: string, challenge: string) {
  const endpoint = new URL(address);
  const hint = /\bresource_metadata="([^"]+)"/iu.exec(challenge)?.[1];
  const base = endpoint.origin + "/.well-known/oauth-protected-resource";
  const resource = await metadata(web, hint ? [hint] : [base + endpoint.pathname, base]);
  if (!resource) {
    return null;
  }
  const info = z
    .object({
      resource: value,
      authorization_servers: z.array(value).min(1),
      scopes_supported: scopeList.optional(),
    })
    .parse(resource);
  const [issuer] = info.authorization_servers;
  if (new URL(info.resource).href !== endpoint.href || !issuer) {
    throw missing();
  }
  const authority = await safeAddress(web, issuer);
  const path = authority.pathname === "/" ? "" : authority.pathname;
  const wellKnown = authority.origin + "/.well-known/";
  const provider = z
    .object({
      issuer: z.literal(issuer),
      authorization_endpoint: value,
      token_endpoint: value,
      code_challenge_methods_supported: z
        .array(z.string())
        .refine((values) => values.includes("S256")),
      registration_endpoint: value.optional(),
      authorization_response_iss_parameter_supported: z.boolean().optional(),
    })
    .parse(
      await metadata(web, [
        wellKnown + "oauth-authorization-server" + path,
        wellKnown + "openid-configuration" + path,
        authority.origin + path + "/.well-known/openid-configuration",
      ]),
    );
  const destination = await safeAddress(web, provider.authorization_endpoint);
  await safeAddress(web, provider.token_endpoint);
  return { provider, destination, scopes: info.scopes_supported ?? [] };
}

/** Makes Runhall known to a provider. Null when it wants a client that a person has set up there. */
async function register(web: ToolWeb, address: string, redirect: string) {
  const response = await request(web, address, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Runhall",
      application_type: "web",
      redirect_uris: [redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  if (response.status >= 400 && response.status < 500) {
    await response.body?.cancel();
    return null;
  }
  return z
    .object({ client_id: value, token_endpoint_auth_method: z.literal("none").optional() })
    .parse(await json(response)).client_id;
}

export async function authorize(
  web: ToolWeb & { baseUrl: string },
  address: string,
  workspaceId: string,
  client: string | null,
  extra: Array<string>,
  challenge: string,
) {
  const found = await findProvider(web, address, challenge);
  if (!found) {
    return { kind: "key" } as const;
  }
  const { provider, destination } = found;
  const { registration_endpoint: registration } = provider;
  const redirect = web.baseUrl + callbackPath;
  const clientId = client || (registration ? await register(web, registration, redirect) : null);
  if (!clientId) {
    return { kind: "client" } as const;
  }
  const state = workspaceId + "." + random();
  const verifier = random();
  const scopes = [...new Set([...(requestedScopes(challenge) ?? found.scopes), ...extra])];
  destination.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirect,
    state,
    resource: address,
    code_challenge: digest(verifier),
    code_challenge_method: "S256",
    ...(scopes.length ? { scope: scopes.join(" ") } : null),
  }).toString();
  if (scopes.length > 64 || destination.href.length > 16_384) {
    throw missing();
  }
  return {
    kind: "authorize" as const,
    state,
    url: destination.href,
    exchange: {
      registration: {
        clientId,
        issuer: provider.issuer,
        tokenUrl: provider.token_endpoint,
        resource: address,
      },
      redirect,
      verifier,
      scopes,
      requireIssuer: provider.authorization_response_iss_parameter_supported === true,
    },
  };
}

export async function issue(
  web: ToolWeb,
  provider: Registration,
  grant: Record<string, string>,
  scopes: Array<string>,
) {
  const response = await request(web, provider.tokenUrl, {
    method: "POST",
    body: new URLSearchParams({
      ...grant,
      client_id: provider.clientId,
      resource: provider.resource,
    }),
  });
  const result = z
    .object({
      access_token: value,
      token_type: z.string().regex(/^bearer$/iu),
      refresh_token: value.optional(),
      expires_in: z.int().nonnegative().optional(),
      scope: z.string().optional(),
    })
    .parse(await json(response));
  const tokens = [result.access_token, result.refresh_token, grant.refresh_token];
  if (tokens.some((token) => token && result.scope?.includes(token))) {
    throw missing();
  }
  return {
    credentials: {
      token: result.access_token,
      refresh: result.refresh_token ?? grant.refresh_token ?? null,
      expires: result.expires_in === undefined ? null : Date.now() + result.expires_in * 1000,
      registration: provider,
    },
    scopes:
      result.scope === undefined
        ? scopes
        : scopeList.parse(result.scope.split(" ").filter(Boolean)),
  };
}

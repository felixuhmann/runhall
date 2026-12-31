import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import {
  isSafeIpAddress,
  assertUrlIsSafeToFetch,
  readBodyAsJson,
  isGuardedFetchError,
} from "guarded-fetch";
import { z } from "zod";
import type { Runtime } from "../../app/runtime.ts";
import { Problem } from "../../platform/problem.ts";

const down = () => new Problem("server_unavailable");
const missing = () => new Problem("sign_in_failed");
const value = z.string().min(1).max(8192);
const scope = z.string().regex(/^[!-~]{1,256}$/u);
const registration = z.object({ clientId: value, tokenUrl: value, issuer: value, resource: value });
export const exchange = z.object({
  registration,
  verifier: value,
  redirect: value,
  requireIssuer: z.boolean(),
  scopes: z.array(scope).max(64),
});
export const credentials = z.object({
  token: value.nullable(),
  refresh: value.nullable(),
  expires: z.number().nullable(),
  registration: registration.nullable(),
});
export type Credentials = z.infer<typeof credentials>;
export const digest = (text: string) => createHash("sha256").update(text).digest("base64url");
const random = () => randomBytes(32).toString("base64url");

/** A preview must not contact a plugin's hosts, even for DNS. */
export function addressOf(runtime: Runtime, address: string) {
  const url = new URL(address);
  if (url.username || url.password || url.search || url.hash) {
    throw missing();
  }
  const host = url.hostname.replaceAll(/^\[|\]$/gu, "");
  if (
    !runtime.testToolOrigins.includes(url.origin) &&
    (url.protocol !== "https:" || (isIP(host) && !isSafeIpAddress(host)))
  ) {
    throw missing();
  }
  return url;
}
export async function safeAddress(runtime: Runtime, address: string) {
  const url = addressOf(runtime, address);
  if (!runtime.testToolOrigins.includes(url.origin)) {
    await assertUrlIsSafeToFetch(url.href, { httpsOnly: true });
  }
  return url;
}

async function request(runtime: Runtime, address: string, init: RequestInit = {}) {
  const url = await safeAddress(runtime, address).catch(() => {
    throw down();
  });
  try {
    const response = await runtime.toolFetch(url, {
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

async function metadata(runtime: Runtime, urls: Array<string>) {
  for (const url of new Set(urls)) {
    const response = await request(runtime, url);
    if (response.status !== 404) {
      return json(response);
    }
    await response.body?.cancel();
  }
  return null;
}

const scopeList = z.array(scope).max(64);
export function requestedScopes(challenge: string) {
  const request = /\bscope="([^"]+)"/iu.exec(challenge)?.[1];
  return scopeList.safeParse(request?.split(" ").filter(Boolean)).data;
}

export const callbackPath = "/api/tool-oauth/callback";

export async function authorize(
  runtime: Runtime,
  address: string,
  workspaceId: string,
  client: string | null,
  extra: Array<string>,
  challenge: string,
) {
  const endpoint = new URL(address);
  const hint = /\bresource_metadata="([^"]+)"/iu.exec(challenge)?.[1];
  const base = endpoint.origin + "/.well-known/oauth-protected-resource";
  const resource = await metadata(runtime, hint ? [hint] : [base + endpoint.pathname, base]);
  if (!resource) {
    return { kind: "key" } as const;
  }
  const info = z
    .object({
      resource: value,
      authorization_servers: z.array(value).min(1),
      scopes_supported: z.array(scope).max(64).optional(),
    })
    .parse(resource);
  if (new URL(info.resource).href !== endpoint.href) {
    throw missing();
  }
  const issuer = info.authorization_servers[0];
  if (!issuer) {
    throw missing();
  }
  const authority = await safeAddress(runtime, issuer);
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
      await metadata(runtime, [
        wellKnown + "oauth-authorization-server" + path,
        wellKnown + "openid-configuration" + path,
        authority.origin + path + "/.well-known/openid-configuration",
      ]),
    );
  const destination = await safeAddress(runtime, provider.authorization_endpoint);
  await safeAddress(runtime, provider.token_endpoint);
  const redirect = runtime.baseUrl + callbackPath;
  let clientId = client;
  if (!clientId) {
    if (!provider.registration_endpoint) {
      return { kind: "client" } as const;
    }
    const response = await request(runtime, provider.registration_endpoint, {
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
      return { kind: "client" } as const;
    }
    clientId = z
      .object({ client_id: value, token_endpoint_auth_method: z.literal("none").optional() })
      .parse(await json(response)).client_id;
  }
  const state = workspaceId + "." + random();
  const verifier = random();
  const scopes = [
    ...new Set([...(requestedScopes(challenge) ?? info.scopes_supported ?? []), ...extra]),
  ];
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
      registration: { clientId, issuer, tokenUrl: provider.token_endpoint, resource: address },
      redirect,
      verifier,
      scopes,
      requireIssuer: provider.authorization_response_iss_parameter_supported === true,
    },
  };
}

export async function issue(
  runtime: Runtime,
  provider: z.infer<typeof registration>,
  grant: Record<string, string>,
  scopes: Array<string>,
) {
  const response = await request(runtime, provider.tokenUrl, {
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

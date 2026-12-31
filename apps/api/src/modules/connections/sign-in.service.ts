import { randomUUID } from "node:crypto";
import { uuid } from "@company/shared";
import type { SignInInput, SignInResult } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { openKey, sealKey } from "../../platform/sealed-key.ts";
import { place } from "./access.service.ts";
import type { Server } from "./connections.repository.ts";
import { callbackPath } from "./connections.rules.ts";
import type { Target } from "./connections.service.ts";
import { checked } from "./connections.service.ts";
import { isRefused } from "./mcp-session.client.ts";
import { listCatalog } from "./mcp.client.ts";
import { authorize, digest, issue } from "./oauth.client.ts";
import { signInAttempt } from "./oauth.schemas.ts";
import type { Credentials } from "./oauth.schemas.ts";

type Details = Omit<SignInInput, "method">;
const attemptPlace = (workspaceId: string, id: string) => ({
  workspaceId,
  connectionId: id,
  address: "tool-oauth",
});
const checkRequest = (runtime: Runtime, userId: string, target: Target, input: Details) =>
  enter(runtime.database, { workspaceId: target.workspaceId, userId, lock: "shared" }, (entry) =>
    checked(entry, target.serverId, input, { runtime, requestId: input.requestId }),
  );

async function publish(
  runtime: Runtime,
  userId: string,
  target: Target,
  input: Details,
  server: Server,
  grant: Credentials,
  scopes: Array<string>,
  signal: AbortSignal,
) {
  const tools = await listCatalog(runtime, server, grant.token, signal);
  const { workspaceId, serverId } = target;
  return enter(runtime.database, { workspaceId, userId, lock: true }, async (entry) => {
    const {
      row,
      repeated,
      server: current,
    } = await checked(entry, serverId, input, {
      runtime,
      requestId: input.requestId,
    });
    if (current.headers !== server.headers) {
      throw new Problem("changed_elsewhere");
    }
    if (repeated) {
      return;
    }
    const { owner, label, requestId } = input;
    const data = {
      workspaceId,
      serverId,
      id: row?.id ?? randomUUID(),
      revision: randomUUID(),
      userId: owner.kind === "me" ? userId : null,
      agentId: owner.kind === "agent" ? owner.agentId : null,
    };
    const sealed = sealKey(
      runtime.encryptionSecret,
      place(server, data),
      JSON.stringify({ ...grant, requestId }),
    );
    await entry.records.connections.save({
      ...data,
      label,
      sealed,
      scopes,
      catalog: tools,
      checkedAt: new Date(),
    });
  });
}

/** The page to come back to is one of this workspace, written so that no part of it means another. */
function checkReturn(runtime: Runtime, workspaceId: string, returnTo: string) {
  const path = URL.parse(returnTo, runtime.baseUrl);
  if (
    !returnTo.startsWith("/w/" + workspaceId + "/") ||
    !path ||
    path.pathname + path.search !== returnTo ||
    /%2f|%5c/iu.test(path.pathname)
  ) {
    throw new Problem("invalid");
  }
}

/** Connects with a key or without anything. Gives what the server says when people have to sign in. */
async function connectDirectly(
  runtime: Runtime,
  userId: string,
  target: Target,
  { method, ...details }: SignInInput,
  server: Server,
  signal: AbortSignal,
): Promise<{ challenge: string } | null> {
  const token = method.kind === "key" ? method.key : null;
  const grant = { token, refresh: null, expires: null, registration: null };
  try {
    await publish(runtime, userId, target, details, server, grant, [], signal);
    return null;
  } catch (error) {
    if (!isRefused(error)) {
      throw error;
    }
    if (method.kind === "key") {
      throw new Problem("sign_in_failed");
    }
    return { challenge: error.challenge };
  }
}

export async function beginSignIn(
  runtime: Runtime,
  userId: string,
  sessionId: string,
  target: Target,
  input: SignInInput,
  signal: AbortSignal,
): Promise<SignInResult> {
  const { workspaceId, serverId } = target;
  checkReturn(runtime, workspaceId, input.returnTo);
  const { server, row, repeated } = await checkRequest(runtime, userId, target, input);
  const refused =
    !repeated && (await connectDirectly(runtime, userId, target, input, server, signal));
  if (!refused) {
    return { kind: "connected" };
  }
  const { method, ...details } = input;
  const signIn = await authorize(
    runtime,
    server.address,
    workspaceId,
    method.kind === "key" ? null : method.clientId,
    row?.scopes ?? [],
    refused.challenge,
  ).catch(() => {
    throw new Problem("sign_in_failed");
  });
  if (signIn.kind !== "authorize") {
    return signIn;
  }
  const id = digest(sessionId + ":" + signIn.state);
  const sealed = sealKey(
    runtime.encryptionSecret,
    attemptPlace(workspaceId, id),
    JSON.stringify({ ...details, exchange: signIn.exchange }),
  );
  await enter(runtime.database, { workspaceId, userId, lock: true }, async (entry) => {
    if ((await checked(entry, serverId, input)).server.headers !== server.headers) {
      throw new Problem("changed_elsewhere");
    }
    await entry.records.connections.remember({
      workspaceId,
      serverId,
      userId,
      agentId: input.owner.kind === "agent" ? input.owner.agentId : null,
      digest: id,
      sealed,
      expiresAt: new Date(Date.now() + 600_000),
    });
  });
  return { kind: "authorize", url: signIn.url };
}

/** What this session began, which can be read once. Null when it is too old or was never begun. */
async function takeAttempt(
  { database, encryptionSecret }: Runtime,
  userId: string,
  workspaceId: string,
  id: string,
) {
  const saved = await enter(database, { workspaceId, userId, lock: true }, ({ records }) =>
    records.connections.consume(id),
  );
  const data = saved && openKey(encryptionSecret, attemptPlace(workspaceId, id), saved.sealed);
  return data ? { serverId: saved.serverId, details: signInAttempt.parse(JSON.parse(data)) } : null;
}
type Attempt = NonNullable<Awaited<ReturnType<typeof takeAttempt>>>;

/** The code in the answer of the provider. Null when the answer is not the one to this attempt. */
function codeIn(query: URLSearchParams, { details }: Attempt, baseUrl: string) {
  const { registration, redirect, requireIssuer } = details.exchange;
  const isOurs =
    [...query.keys()].every((key) => query.getAll(key).length === 1) &&
    !query.has("error") &&
    redirect === baseUrl + callbackPath &&
    (query.has("iss") ? query.get("iss") === registration.issuer : !requireIssuer);
  return isOurs ? query.get("code") : null;
}

/** Spends the code and saves the account. False when the server has another address by now. */
async function connectWith(
  runtime: Runtime,
  userId: string,
  target: Target,
  { details }: Attempt,
  code: string,
  signal: AbortSignal,
) {
  const { registration, verifier, redirect, scopes } = details.exchange;
  const { server } = await checkRequest(runtime, userId, target, details);
  if (server.address !== registration.resource) {
    return false;
  }
  const grant = {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: redirect,
  };
  const { credentials, scopes: granted } = await issue(runtime, registration, grant, scopes);
  await publish(runtime, userId, target, details, server, credentials, granted, signal);
  return true;
}

/** Gives the page to go to, which says whether it worked. */
export async function finishSignIn(
  runtime: Runtime,
  userId: string,
  sessionId: string,
  query: URLSearchParams,
  signal: AbortSignal,
) {
  const state = query.get("state");
  const workspaceId = uuid.safeParse(state?.split(".")[0]).data;
  if (!workspaceId || !state) {
    return "/workspaces";
  }
  let path = new URL("/w/" + workspaceId + "/connections/mcp-servers", runtime.baseUrl);
  let isConnected = false;
  try {
    const id = digest(sessionId + ":" + state);
    const attempt = await takeAttempt(runtime, userId, workspaceId, id);
    if (attempt) {
      path = new URL(attempt.details.returnTo, runtime.baseUrl);
      const code = codeIn(query, attempt, runtime.baseUrl);
      const target = { workspaceId, serverId: attempt.serverId };
      isConnected = !!code && (await connectWith(runtime, userId, target, attempt, code, signal));
    }
  } catch {
    // The page only says that it failed. Nothing of the attempt is left.
  }
  path.searchParams.set("sign-in", isConnected ? "connected" : "failed");
  return path.pathname + path.search;
}

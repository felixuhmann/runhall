import { randomUUID } from "node:crypto";
import { uuid, toolSignInInput } from "@company/shared";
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
import { isRefused, listCatalog } from "./mcp.client.ts";
import { authorize, digest, exchange, issue } from "./oauth.client.ts";
import type { Credentials } from "./oauth.client.ts";

const attempt = toolSignInInput.omit({ method: true }).extend({ exchange });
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

export async function beginSignIn(
  runtime: Runtime,
  userId: string,
  sessionId: string,
  target: Target,
  input: SignInInput,
  signal: AbortSignal,
): Promise<SignInResult> {
  const { returnTo } = input;
  const path = URL.parse(returnTo, runtime.baseUrl);
  if (
    !returnTo.startsWith("/w/" + target.workspaceId + "/") ||
    !path ||
    path.pathname + path.search !== returnTo ||
    /%2f|%5c/iu.test(path.pathname)
  ) {
    throw new Problem("invalid");
  }
  const { server, row, repeated } = await checkRequest(runtime, userId, target, input);
  if (repeated) {
    return { kind: "connected" };
  }
  const { workspaceId, serverId } = target;
  const { method, ...details } = input;
  let challenge: string;
  try {
    await publish(
      runtime,
      userId,
      target,
      details,
      server,
      {
        token: method.kind === "key" ? method.key : null,
        refresh: null,
        expires: null,
        registration: null,
      },
      [],
      signal,
    );
    return { kind: "connected" };
  } catch (error) {
    if (!isRefused(error)) {
      throw error;
    }
    if (method.kind === "key") {
      throw new Problem("sign_in_failed");
    }
    challenge = error.challenge;
  }
  const signIn = await authorize(
    runtime,
    server.address,
    workspaceId,
    method.clientId,
    row?.scopes ?? [],
    challenge,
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
  const back = (status: "connected" | "failed") => {
    path.searchParams.set("sign-in", status);
    return path.pathname + path.search;
  };
  try {
    const id = digest(sessionId + ":" + state);
    const saved = await enter(
      runtime.database,
      { workspaceId, userId, lock: true },
      ({ records }) => records.connections.consume(id),
    );
    if (!saved) {
      return back("failed");
    }
    const data = openKey(runtime.encryptionSecret, attemptPlace(workspaceId, id), saved.sealed);
    if (!data) {
      return back("failed");
    }
    const details = attempt.parse(JSON.parse(data));
    path = new URL(details.returnTo, runtime.baseUrl);
    const { registration, verifier, redirect, requireIssuer, scopes } = details.exchange;
    const code = query.get("code");
    if (
      [...query.keys()].some((key) => query.getAll(key).length !== 1) ||
      !code ||
      query.has("error") ||
      redirect !== runtime.baseUrl + callbackPath ||
      ((requireIssuer || query.has("iss")) && query.get("iss") !== registration.issuer)
    ) {
      return back("failed");
    }
    const target = { workspaceId, serverId: saved.serverId };
    const { server } = await checkRequest(runtime, userId, target, details);
    if (server.address !== registration.resource) {
      return back("failed");
    }
    const result = await issue(
      runtime,
      registration,
      { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect },
      scopes,
    );
    await publish(
      runtime,
      userId,
      target,
      details,
      server,
      result.credentials,
      result.scopes,
      signal,
    );
    return back("connected");
  } catch {
    return back("failed");
  }
}

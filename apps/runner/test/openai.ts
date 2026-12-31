import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { z } from "zod";
import type { ChatGptEndpoints } from "../src/chatgpt/tokens.ts";
import type { Tokens } from "./anthropic.ts";

const request = z
  .object({ model: z.string(), instructions: z.string().default(""), input: z.array(z.json()) })
  .loose();
export type OpenAiAsked = z.infer<typeof request> & { token: string };

export interface OpenAiAnswer {
  /** In pieces, as the model writes it. */
  text?: string | Array<string>;
  /** What the model writes for its one tool, which runs JavaScript. */
  code?: string;
  /** What it calls instead where Codex gives it no such tool. */
  calls?: Array<[name: string, input: object]>;
  /** A search of OpenAI's own. */
  searched?: string;
  /** Null when OpenAI does not say. */
  tokens?: Tokens | null;
  /** Fails instead. */
  status?: number;
  error?: { code: string; message: string };
  /** Breaks off after its text and calls. */
  isCut?: boolean;
  /** Its connection breaks there instead. */
  isLost?: boolean;
  /** Says after its text and calls that it cannot go on. */
  gaveUp?: { code: string; message: string };
  until?: Promise<unknown>;
  /** Whether its text is the answer. Null when OpenAI does not say. */
  phase?: "commentary" | "final_answer" | null;
  /** Waits for this after its text is complete. */
  lingers?: Promise<unknown>;
}

const PLAN = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
export const MODELS = [
  { slug: "gpt-6.2-sol", display_name: "GPT-6.2 Sol", visibility: "list" },
  { slug: "gpt-hidden", display_name: "Hidden", visibility: "hide" },
];

const json = (res: ServerResponse, status: number, body: object) => {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
};
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/**
 * Stands in for OpenAI: its API, so that tests can run the real Codex, and the sign-in. `next` gives
 * the answer to each request of the model.
 */
export async function startOpenAi(
  next: (asked: OpenAiAsked) => OpenAiAnswer | Promise<OpenAiAnswer>,
) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const asked: Array<OpenAiAsked> = [];
  /** What the sign-in heard, and what it will say. A test changes these. */
  const signIn = {
    subject: "user-1",
    scope: PLAN,
    isRefused: false,
    /** Breaks off whoever wants to take a token back. */
    isOutOfReach: false,
    nonce: null as string | null,
    /** What its ID token says otherwise, and the keys that it lists beside its own. */
    head: {} as object,
    claims: (_clientId: string): object => ({}),
    keys: [] as Array<object>,
    /** Seconds that an access token works. */
    lasts: 3600,
    refreshError: null as { status: number; error: string } | null,
    /** Waits for this before it gives a new token. */
    until: Promise.resolve() as Promise<unknown>,
    authorized: [] as Array<URLSearchParams>,
    granted: [] as Array<URLSearchParams>,
    revoked: [] as Array<URLSearchParams>,
  };
  /** What the list of models answers. A test changes it. */
  const list = { status: 200, until: () => Promise.resolve() };
  /** The tokens that work now. */
  const access = new Set<string>();
  const refresh = new Set<string>();
  const codes = new Map<string, URLSearchParams>();
  let url = "";

  /** One set of tokens. Everything of it carries a mark that a test can look for. */
  function grant(clientId: string, nonce: string | null) {
    const tokens = {
      access_token: "eyJhY2Nlc3M.LEAK" + randomUUID() + ".sig",
      refresh_token: "LEAK-refresh-" + randomUUID(),
    };
    access.add(tokens.access_token);
    refresh.add(tokens.refresh_token);
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: url,
      aud: clientId,
      sub: signIn.subject,
      email: signIn.subject + "@example.com",
      exp: now + 3600,
      nonce,
      ...signIn.claims(clientId),
    };
    const signed = part({ alg: "RS256", kid: "one", ...signIn.head }) + "." + part(claims);
    const signature = sign("RSA-SHA256", Buffer.from(signed), privateKey).toString("base64url");
    return {
      ...tokens,
      id_token: signed + "." + signature,
      token_type: "Bearer",
      expires_in: signIn.lasts,
      scope: signIn.scope,
    };
  }

  const auth: Record<
    string,
    (req: IncomingMessage, res: ServerResponse, at: URL) => Promise<void> | void
  > = {
    "/.well-known/openid-configuration": (_, res) => {
      json(res, 200, { issuer: url, revocation_endpoint: url + "/revoke" });
    },
    "/.well-known/jwks.json": (_, res) => {
      json(res, 200, {
        keys: [...signIn.keys, { ...publicKey.export({ format: "jwk" }), kid: "one" }],
      });
    },
    "/api/accounts/authorize": (_, res, { searchParams: given }) => {
      signIn.authorized.push(given);
      const back = new URL(given.get("redirect_uri") ?? "");
      back.searchParams.set("state", given.get("state") ?? "");
      if (signIn.isRefused) {
        back.searchParams.set("error", "access_denied");
      } else {
        const code = randomUUID();
        codes.set(code, given);
        back.searchParams.set("code", code);
        if (given.get("client_id") === "dynamic_agent_client") {
          back.searchParams.set("client_id", "oaiapp_" + randomUUID());
        }
      }
      res.writeHead(302, { location: back.href }).end();
    },
    "/api/accounts/oauth/token": async (req, res) => {
      const given = new URLSearchParams(await text(req));
      signIn.granted.push(given);
      const clientId = given.get("client_id") ?? "";
      if (given.get("grant_type") === "authorization_code") {
        const begun = codes.get(given.get("code") ?? "");
        codes.delete(given.get("code") ?? "");
        const verifier = given.get("code_verifier") ?? "";
        const challenge = createHash("sha256").update(verifier).digest("base64url");
        if (
          begun?.get("code_challenge") !== challenge ||
          begun.get("redirect_uri") !== given.get("redirect_uri") ||
          !clientId.startsWith("oaiapp_")
        ) {
          json(res, 400, { error: "invalid_grant" });
          return;
        }
        json(res, 200, grant(clientId, signIn.nonce ?? begun.get("nonce")));
        return;
      }
      await signIn.until;
      if (signIn.refreshError) {
        json(res, signIn.refreshError.status, { error: signIn.refreshError.error });
      } else if (refresh.delete(given.get("refresh_token") ?? "")) {
        json(res, 200, grant(clientId, null));
      } else {
        json(res, 400, { error: "refresh_token_reused" });
      }
    },
    "/revoke": async (req, res) => {
      if (signIn.isOutOfReach) {
        res.destroy();
        return;
      }
      const given = new URLSearchParams(await text(req));
      signIn.revoked.push(given);
      refresh.delete(given.get("token") ?? "");
      res.writeHead(200).end();
    },
  };

  async function respond(req: IncomingMessage, res: ServerResponse, token: string) {
    const question = { ...request.parse(JSON.parse(await text(req))), token };
    asked.push(question);
    const id = String(asked.length);
    const {
      text: words = [],
      code: script,
      calls: functions = [],
      searched,
      tokens = { input: 10, output: 5 },
      status = 200,
      error,
      isCut = false,
      isLost = false,
      gaveUp,
      until,
      phase = script === undefined ? "final_answer" : "commentary",
      lingers,
    } = await next(question);
    const hasScripts = JSON.stringify(question.input).includes('"type":"custom","name":"exec"');
    const code = hasScripts ? script : undefined;
    const calls = hasScripts ? [] : functions;
    if (error) {
      await until;
      json(res, status, { error: { type: "invalid_request_error", ...error } });
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type: string, rest: object) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`);
    send("response.created", { response: { id } });
    let index = 0;
    const done = (item: object) => {
      send("response.output_item.done", { output_index: index, item });
      index += 1;
    };
    if (searched !== undefined) {
      const action = { type: "search", query: searched };
      done({ type: "web_search_call", id: "ws_" + id, status: "completed", action });
    }
    const pieces = [words].flat();
    if (pieces.length > 0) {
      const message = { type: "message", role: "assistant", id: "msg_" + id, phase };
      send("response.output_item.added", {
        output_index: index,
        item: { ...message, content: [] },
      });
      for (const delta of pieces) {
        send("response.output_text.delta", {
          output_index: index,
          item_id: message.id,
          content_index: 0,
          delta,
        });
      }
      await until;
      done({ ...message, content: [{ type: "output_text", text: pieces.join("") }] });
      await lingers;
    }
    if (code !== undefined) {
      done({
        type: "custom_tool_call",
        namespace: "functions",
        name: "exec",
        id: "ct_" + id,
        call_id: "exec_" + id,
        input: code,
      });
    }
    for (const [name, input] of calls) {
      done({
        type: "function_call",
        namespace: "functions",
        name,
        call_id: "call_" + randomUUID(),
        arguments: JSON.stringify(input),
      });
    }
    await until;
    if (isLost) {
      res.destroy();
      return;
    }
    const read = tokens?.cacheRead ?? 0;
    const wrote = tokens?.cacheWrite ?? 0;
    const input = (tokens?.input ?? 0) + read + wrote;
    if (gaveUp) {
      send("response.failed", { response: { id, status: "failed", error: gaveUp } });
    } else if (!isCut) {
      send("response.completed", {
        response: {
          id,
          usage: tokens && {
            input_tokens: input,
            input_tokens_details: { cached_tokens: read, cache_write_tokens: wrote },
            output_tokens: tokens.output,
            total_tokens: input + tokens.output,
          },
        },
      });
    }
    res.end();
  }

  const server = createServer((req, res) => {
    const at = new URL(req.url ?? "", url);
    const token = req.headers.authorization?.replace(/^Bearer /u, "") ?? "";
    void (async () => {
      const page = auth[at.pathname];
      if (page) {
        await page(req, res, at);
      } else if (!access.has(token)) {
        json(res, 401, { error: { code: "subscription_sharing_invalid_user", message: "No" } });
      } else if (at.pathname === "/v1/models" && list.status !== 200) {
        json(res, list.status, { error: { code: "no", message: "No" } });
      } else if (at.pathname === "/v1/models") {
        // Codex takes its own list, because this one says too little for it.
        await list.until();
        json(res, 200, { models: at.searchParams.has("client_version") ? [] : MODELS });
      } else if (at.pathname === "/v1/responses") {
        await respond(req, res, token);
      } else {
        res.writeHead(404).end();
      }
    })().catch(() => {
      res.destroy();
    });
  });
  // Node closes a connection that was idle for 6 seconds. When Codex asks again at that moment, its turn
  // fails and Runhall begins it a second time.
  server.keepAliveTimeout = 0;
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done);
  });
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- It listens on a port.
  url = "http://127.0.0.1:" + String((server.address() as AddressInfo).port);
  const endpoints: ChatGptEndpoints = { auth: url, api: url + "/v1" };
  return {
    url,
    endpoints,
    asked,
    signIn,
    list,
    access,
    refresh,
    grant,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

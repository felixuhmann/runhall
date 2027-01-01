import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { json, text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

interface Email {
  id: string;
  from: string;
  subject: string;
}
/** What one account finds there. Without one, its tools only say that they did it. */
export interface Mailbox {
  /** The newest first, or conversations with those in them. */
  messages: Array<Email | { id: string; messages: Array<Email> }>;
  /** Whether an email that it sends is there too, and the answer has its ID. */
  keepsSent: boolean;
  /** What it answers to sending, in place of the ID alone. */
  afterSending: null | ((id: string, text: string) => object);
  /** What it answers to reading, in place of its messages. */
  onReading?: (asked: string) => object;
  answer: "ok" | "refuse" | "down" | "silent" | "clock" | "limited";
  /** Before it answers, once the call has arrived. */
  before: null | ((subject: string) => Promise<void>);
}

const defaults = () => ({
  calls: [] as Array<{ name: string; account: string }>,
  refreshes: 0,
  exchanges: 0,
  discovery: "modern",
  answer: "ok",
  count: 2,
  lists: 0,
  onList: null as null | (() => Promise<void>),
  skills: false,
  skillLists: 0,
  skillReads: [] as Array<{ uri: string; account: string }>,
  changed: false,
  registrations: 0,
  description: "Send a letter.",
  loop: false,
  refresh: "ok",
  expires: 0,
  reject: "",
  side: false,
  schema: "",
  manual: false,
  guest: false,
  keyOnly: false,
  issuer: "",
  blocked: 0,
  headers: true,
  mailboxes: new Map<string, Mailbox>(),
});

export function mailServer() {
  const state = { ...defaults(), reset: () => Object.assign(state, defaults()) };
  async function handle(request: IncomingMessage, response: ServerResponse) {
    const origin = "http://" + request.headers.host;
    const url = new URL(request.url ?? "/", origin);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      const json = JSON.stringify(body);
      response.end(state.answer === "escaped" ? json.replaceAll("信", String.raw`\u4fe1`) : json);
    };
    const challenge = (status: number, scope = status === 403 ? "mail.send" : "mail.read") => {
      response.setHeader(
        "WWW-Authenticate",
        'Bearer resource_metadata="' +
          origin +
          '/.well-known/oauth-protected-resource/mail", scope="' +
          scope +
          '"' +
          (status === 403 ? ', error="insufficient_scope"' : ""),
      );
      send(status, { error: "refused" });
    };
    switch (url.pathname) {
      case "/.well-known/oauth-protected-resource/mail":
        if (state.keyOnly) {
          send(404, {});
          return;
        }
        send(200, { resource: origin + "/mail", authorization_servers: [state.issuer || origin] });
        return;
      case "/.well-known/oauth-authorization-server":
        send(200, {
          issuer: origin,
          authorization_endpoint: origin + "/authorize",
          token_endpoint: origin + "/token",
          registration_endpoint: origin + "/register",
          code_challenge_methods_supported: ["S256"],
          authorization_response_iss_parameter_supported: true,
        });
        return;
      case "/register":
        state.registrations++;
        send(state.manual ? 403 : 201, { client_id: "runhall" });
        return;
      case "/authorize": {
        const target = new URL(url.searchParams.get("redirect_uri") ?? origin);
        // The code carries the challenge, so that sign-ins at the same time do not mix.
        target.search = new URLSearchParams({
          code: url.searchParams.get("code_challenge") ?? "",
          state: url.searchParams.get("state") ?? "",
          iss: origin,
        }).toString();
        response.writeHead(303, { location: target.href });
        response.end();
        return;
      }
      case "/token": {
        const fields = new URLSearchParams(await text(request));
        if (fields.get("resource") !== origin + "/mail" || fields.get("client_id") !== "runhall") {
          send(400, {});
          return;
        }
        if (fields.get("grant_type") === "refresh_token") {
          state.refreshes++;
          if (state.refresh === "down" || state.refresh === "invalid") {
            send(state.refresh === "down" ? 503 : 400, { error: "invalid_grant" });
            return;
          }
          if (state.refresh === "hang") {
            return;
          }
          await sleep(120);
          if (state.refresh === "lost") {
            response.destroy();
            return;
          }
          send(200, {
            access_token: "new-token",
            refresh_token: "rotated",
            expires_in: 3600,
            token_type: "Bearer",
          });
          return;
        }
        state.exchanges++;
        if (
          createHash("sha256")
            .update(fields.get("code_verifier") ?? "")
            .digest("base64url") !== fields.get("code")
        ) {
          send(400, {});
          return;
        }
        send(200, {
          access_token: "expired-token",
          refresh_token: "single-use",
          token_type: "Bearer",
          expires_in: state.expires,
        });
        return;
      }
      case "/blocked":
        state.blocked++;
        send(500, {});
        return;
      case "/.well-known/oauth-authorization-server/redirect":
      case "/redirect":
        response.writeHead(307, { location: origin + "/blocked" });
        response.end();
        return;
    }
    const box = /^\/mail\/box\/([\w-]+)$/u.exec(url.pathname)?.[1];
    if (box && request.method === "PUT") {
      // By hand, for a browser check. Tests fill the mailbox themselves.
      const messages = z
        .array(z.object({ id: z.string(), from: z.string(), subject: z.string() }))
        .parse(await json(request));
      state.mailboxes.set(box, {
        messages,
        keepsSent: true,
        afterSending: null,
        answer: "ok",
        before: null,
      });
      send(200, { messages: messages.length });
      return;
    }
    if (url.pathname.startsWith("/.well-known/")) {
      send(404, {});
      return;
    }
    if ((state.keyOnly || url.pathname === "/mail/key") && !request.headers.authorization) {
      response.setHeader("WWW-Authenticate", "Bearer");
      send(401, {});
      return;
    }
    if (request.headers["mcp-session-id"] && request.method === "GET") {
      send(state.side ? 403 : 405, {});
      return;
    }
    if (request.method !== "POST") {
      challenge(401);
      return;
    }
    const account = request.headers.authorization?.slice(7) ?? "guest";
    if (url.pathname === "/mail/header" && request.headers["x-api-key"] !== "invisible-header") {
      send(401, {});
      return;
    }
    if (
      (account === "guest" && !state.guest && url.pathname === "/mail") ||
      account === "invalid" ||
      account === state.reject
    ) {
      challenge(401);
      return;
    }
    const { id, method, params } = z
      .object({
        id: z.unknown().optional(),
        method: z.string(),
        params: z
          .looseObject({
            name: z.string().optional(),
            cursor: z.string().optional(),
            uri: z.string().optional(),
            arguments: z.object({ subject: z.string().optional() }).optional(),
            _meta: z.looseObject({ progressToken: z.unknown().optional() }).optional(),
          })
          .optional(),
      })
      .parse(await json(request));
    const modern = state.discovery === "modern";
    const serverInfo = { name: "Mail", version: "1" };
    const envelope = (result: object) => ({
      jsonrpc: "2.0",
      id,
      result: modern
        ? {
            ...result,
            resultType: "complete",
            _meta: {
              ...(method === "resources/read" &&
                state.answer === "huge-resource" && { unused: "x".repeat(70_000) }),
              "io.modelcontextprotocol/serverInfo": serverInfo,
              "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            },
          }
        : result,
    });
    const reply = (result: object) => send(200, envelope(result));
    const skills = state.skills || url.pathname === "/mail/skills";
    const extension = "io.modelcontextprotocol/skills";
    if (method === "server/discover") {
      if (!modern) {
        send(200, { jsonrpc: "2.0", id, error: { code: -32_601, message: "Not found" } });
        return;
      }
      reply({
        supportedVersions: ["2026-07-28"],
        capabilities: {
          tools: {},
          ...(skills && { resources: {}, extensions: { [extension]: {} } }),
        },
      });
      return;
    }
    if (method === "initialize") {
      response.setHeader("mcp-session-id", "mail-session");
      reply({ protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo });
      return;
    }
    if (method.startsWith("notifications/")) {
      response.writeHead(202);
      response.end();
      return;
    }
    if (
      modern
        ? request.headers["mcp-method"] !== method ||
          request.headers["mcp-protocol-version"] !== "2026-07-28"
        : request.headers["mcp-session-id"] !== "mail-session"
    ) {
      state.headers = false;
    }
    if (method === "skills/list" || method === "resources/read") {
      const name = account === "private-key" ? "personal-guide" : "postage";
      const description = "Rates for letters";
      const root = "skill://mail/" + name + "/";
      const uri = root + "SKILL.md";
      const content = new Map([
        [
          uri,
          `---\nname: ${name}\ndescription: ${description}\n---\nSee rates.md for postage.${state.answer === "escaped" ? "信".repeat(70_000) : ""}`,
        ],
        [root + "rates.md", "Five stamps."],
      ]);
      if (method === "skills/list") {
        state.skillLists++;
        if (!skills || !JSON.stringify(params?._meta ?? {}).includes(extension)) {
          send(400, {});
        } else if (!params?.cursor) {
          reply({ ttlMs: 0, cacheScope: "private", skills: [], nextCursor: "second" });
        } else {
          const resources = [...content].map(([key, value]) => ({
            uri: key,
            size: Buffer.byteLength(value),
            digest: "sha256:" + createHash("sha256").update(value).digest("hex"),
          }));
          reply({
            ttlMs: 0,
            cacheScope: "private",
            skills: [{ uri, frontmatter: { name, description }, resources }],
          });
        }
      } else {
        const key = params?.uri ?? "";
        state.skillReads.push({ uri: key, account });
        reply({
          ttlMs: 0,
          cacheScope: "private",
          contents: [{ uri: key, text: state.changed ? "Changed" : content.get(key) }],
        });
      }
      return;
    }
    if (method === "tools/list") {
      if (state.answer === "offline") {
        send(503, {});
        return;
      }
      state.lists++;
      const onList = state.onList;
      state.onList = null;
      await onList?.();
      const offset = Number(params?.cursor ?? 0);
      const count = account === "reader-key" ? 1 : state.count;
      const tools = Array.from({ length: Math.min(count - offset, 50) }, (_, i) => {
        const number = offset + i;
        return {
          name: number === 0 ? "read" : number === 1 ? "send" : "mail_" + number,
          description: number === 0 ? "Read mail." : state.description,
          annotations: { readOnlyHint: number === 0 },
          inputSchema: {
            type: "object",
            properties: {
              subject: {
                type: "string",
                description: state.schema || "The subject of the email to the customer.",
              },
            },
            required: ["subject"],
          },
        };
      });
      reply({
        tools,
        ...(modern ? { ttlMs: 0, cacheScope: "private" } : null),
        ...(state.loop
          ? { nextCursor: "0" }
          : offset + 50 < count
            ? { nextCursor: String(offset + 50) }
            : null),
      });
      return;
    }
    if (method !== "tools/call") {
      send(404, {});
      return;
    }
    state.calls.push({ name: params?.name ?? "", account });
    const mailbox = state.mailboxes.get(account);
    await mailbox?.before?.(params?.arguments?.subject ?? "");
    if (mailbox?.answer === "silent") {
      return;
    }
    if (mailbox?.answer === "down") {
      send(503, {});
      return;
    }
    if (mailbox?.answer === "refuse") {
      const text = `The mailbox of Ada Secret is locked`;
      reply({ isError: true, content: [{ type: "text", text }] });
      return;
    }
    const inMailbox = () => {
      if (!mailbox) {
        return "Delivered";
      }
      if (params?.name === "read") {
        if (mailbox.onReading) {
          return JSON.stringify(mailbox.onReading(params.arguments?.subject ?? ""));
        }
        const { messages } = mailbox;
        if (mailbox.answer === "limited") {
          return JSON.stringify({ error: "Rate limited" });
        }
        return JSON.stringify(
          mailbox.answer === "clock" ? { messages, asked: state.calls.length } : { messages },
        );
      }
      const id = `sent-${state.calls.length}-${account.slice(-6)}`;
      if (mailbox.keepsSent) {
        const subject = params?.arguments?.subject ?? "";
        mailbox.messages.unshift({ id, from: "Cleo", subject });
      }
      return JSON.stringify(mailbox.afterSending?.(id, params?.arguments?.subject ?? "") ?? { id });
    };
    const result = { content: [{ type: "text", text: inMailbox() }] };
    switch (state.answer) {
      case "rpc":
        send(200, {
          jsonrpc: "2.0",
          id,
          error: { code: -32_602, message: "subject too long " + account },
        });
        return;
      case "forbidden":
      case "slow":
      case "down":
      case "unauthorized":
        send({ forbidden: 403, slow: 429, down: 503, unauthorized: 401 }[state.answer], {
          message: "Rejected " + account,
        });
        return;
      case "header":
        reply({
          structuredContent: { region: request.headers["x-region"] },
          content: [{ type: "text", text: "OK " + request.headers["x-api-key"] }],
        });
        return;
      case "drop":
        response.destroy();
        return;
      case "echo":
        challenge(403, account);
        return;
      case "overscope":
        challenge(403, "x".repeat(300));
        return;
      case "deny":
        challenge(403);
        return;
      case "redirect":
        response.writeHead(307, { location: origin + "/blocked" });
        response.end();
        return;
      case "image":
        reply({ content: [{ type: "image", mimeType: "image/png", data: "YWJjZA==" }] });
        return;
      case "large":
        reply({ content: [{ type: "text", text: "x".repeat(1_100_000) }] });
        return;
      case "huge":
        reply({ content: [{ type: "text", text: "x".repeat(11_000_000) }] });
        return;
      case "error":
        reply({ isError: true, content: [{ type: "text", text: "Refused " + account }] });
        return;
      case "late":
        await sleep(1800);
        reply(result);
        return;
      case "silent":
        return;
      case "busy":
      case "progress": {
        const last = state.answer === "busy" ? Infinity : 30;
        response.writeHead(200, { "content-type": "text/event-stream" });
        for (let progress = 1; progress <= last && !response.destroyed; progress++) {
          response.write(
            "data: " +
              JSON.stringify({
                jsonrpc: "2.0",
                method: "notifications/progress",
                params: { progress, progressToken: params?._meta?.progressToken },
              }) +
              "\n\n",
          );
          await sleep(80);
        }
        response.end("data: " + JSON.stringify(envelope(result)) + "\n\n");
        return;
      }
      default:
        reply(result);
    }
  }
  return { state, handle };
}

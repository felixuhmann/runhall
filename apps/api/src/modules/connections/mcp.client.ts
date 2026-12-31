import { createHash } from "node:crypto";
import { serverHeaders } from "@company/shared";
import { Client, ProtocolError, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Tool, CallToolResult } from "@modelcontextprotocol/client";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";
import { z } from "zod";
import { Problem, isProblem } from "../../platform/problem.ts";
import { openKey } from "../../platform/sealed-key.ts";
import type { ModelFetch } from "../models/endpoint.client.ts";
import type { RUN_LIMITS } from "../runs/limits.rules.ts";
import { UNKNOWN } from "../runs/requests.text.ts";
import { filesOf, manifest } from "../skills/server-skills.schemas.ts";
import type { Manifest, Resource } from "../skills/server-skills.schemas.ts";
import { schema, catalog } from "./connections.schemas.ts";

/** What a session with a server needs of this installation. */
interface Setup {
  toolFetch: ModelFetch;
  encryptionSecret: string;
  limits: Pick<typeof RUN_LIMITS, "discovery" | "toolTotal" | "toolSilence">;
}
/** A server of a workspace. Its headers are sealed for this place. */
interface Server {
  workspaceId: string;
  id: string;
  address: string;
  headers: string;
}

const MAX_BYTES = 10 * 1024 * 1024;
const extension = "io.modelcontextprotocol/skills";

const pageSchema = z.object({
  ttlMs: z.number(),
  cacheScope: z.enum(["private", "public"]),
  skills: z.array(z.unknown()),
  nextCursor: z.string().optional(),
});

async function listServerSkills(
  client: Client,
  signal: AbortSignal,
  redact: (text: string) => string,
) {
  const skills: Array<Manifest> = [];
  let skillProblem = null;
  const seen = new Set<string>();
  const uris = new Set<string>();
  let cursor: string | undefined;
  do {
    if (seen.size >= 128 || seen.has(cursor ?? "")) {
      throw new Problem("server_unavailable");
    }
    seen.add(cursor ?? "");
    const page = await client.request(
      { method: "skills/list", params: cursor ? { cursor } : {} },
      pageSchema,
      { signal },
    );
    for (const entry of page.skills) {
      try {
        const skill = manifest.parse(entry);
        const raw = JSON.stringify(skill);
        if (uris.has(skill.uri) || redact(raw) !== raw || raw.includes(String.raw`\u0000`)) {
          throw new Error("Invalid skill");
        }
        filesOf(skill);
        uris.add(skill.uri);
        skills.push(skill);
      } catch {
        skillProblem = "Some skills have incomplete, dynamic or invalid file lists.";
      }
    }
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return { skills, skillProblem };
}
export type ToolInput = z.infer<typeof schema>;

export const headerPlace = ({ workspaceId, id, address }: Omit<Server, "headers">) => ({
  workspaceId,
  connectionId: id,
  address: "headers:" + address,
});

export const isRefused = (error: unknown): error is Refused =>
  error instanceof Error && error.name === "Refused";
class Refused extends Error {
  override readonly name = "Refused";
  constructor(
    readonly status: number,
    readonly challenge: string,
    readonly answer: Outcome | null,
  ) {
    super("Sign in again.");
  }
}

function describe(tool: Tool) {
  const definition = JSON.stringify(tool, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : Number(a > b))),
        )
      : value,
  );
  return {
    name: tool.name,
    description: (tool.description ?? "").slice(0, 1000),
    inputSchema: tool.inputSchema,
    readOnly: tool.annotations?.readOnlyHint === true,
    fingerprint: createHash("sha256").update(definition).digest("hex"),
  };
}

export type Outcome =
  | { kind: "failed" | "unknown" | "blocked"; text: string }
  | { kind: "success"; text: string; truncated: boolean };

const unknownOutcome: Outcome = {
  kind: "unknown",
  text: UNKNOWN,
};

function output(result: CallToolResult, redact: (text: string) => string): Outcome {
  const parts = result.content.map((block) => {
    if (block.type === "text") {
      return block.text;
    }
    if (block.type === "resource" && "text" in block.resource) {
      return block.resource.text;
    }
    if (block.type === "resource_link") {
      return block.uri;
    }
    return block.type === "image"
      ? "[Image omitted: " + block.mimeType + "]"
      : "[Binary data omitted]";
  });
  if (result.structuredContent !== undefined) {
    parts.unshift(JSON.stringify(result.structuredContent));
  }
  const text = redact(parts.join("\n")).replaceAll("\0", "").toWellFormed();
  const truncated = Buffer.byteLength(text) > 1024 * 1024;
  const body = truncated
    ? Buffer.from(text)
        .subarray(0, 1024 * 1024 - 32)
        .toString() + "\n[Response cut short]"
    : text;
  return result.isError
    ? { kind: "failed", text: body }
    : { kind: "success", text: body, truncated };
}

async function errorText(response: Response) {
  const chunks = [];
  let length = 0;
  if (!response.body) {
    return "";
  }
  for await (const chunk of response.body) {
    chunks.push(chunk);
    length += chunk.byteLength;
    if (length >= 16_384) {
      break;
    }
  }
  const text = Buffer.concat(chunks).toString().trim();
  try {
    const { message, error, error_description } = z
      .object({
        message: z.string().optional(),
        error: z.union([z.string(), z.object({ message: z.string() })]).optional(),
        error_description: z.string().optional(),
      })
      .parse(JSON.parse(text));
    return (
      message ?? error_description ?? (typeof error === "string" ? error : error?.message) ?? text
    );
  } catch {
    return text;
  }
}

export function invalidInput(inputSchema: ToolInput, input: ToolInput) {
  try {
    const check = new AjvJsonSchemaValidator().getValidator(inputSchema)(input);
    return check.valid
      ? null
      : "Not sent. Invalid arguments. " + (check.errorMessage ?? "").slice(0, 1000);
  } catch {
    return "Not sent. The tool has an invalid input schema.";
  }
}

interface Call {
  name: string;
  fingerprint: string;
  input: ToolInput;
  beforeSend: () => Promise<boolean>;
  progress?: (value: number) => void;
}

interface Session {
  client: Client;
  signal: AbortSignal;
  supportsSkills: boolean;
  redact: (text: string) => string;
  afterSend: (error: unknown) => Outcome;
}

async function session<T>(
  setup: Setup,
  server: Server,
  token: string | null,
  stop: AbortSignal,
  { beforeSend, resourceLimit = 0 }: { beforeSend?: Call["beforeSend"]; resourceLimit?: number },
  work: (session: Session) => Promise<T>,
): Promise<T> {
  const { address } = server;
  const opened = openKey(setup.encryptionSecret, headerPlace(server), server.headers);
  if (!opened) {
    throw new Problem("sign_in_failed");
  }
  const custom = serverHeaders.parse(JSON.parse(opened));
  const secrets = Object.values(custom);
  if (token) {
    secrets.push(token);
  }
  const encoded = secrets.map((secret) => JSON.stringify(secret).slice(1, -1));
  const sensitive = [...new Set([...encoded, ...secrets])];
  const redact = (value: string) =>
    sensitive.reduce((text, secret) => text.replaceAll(secret, "[redacted]"), value);
  const failure = (text: string): Outcome => ({
    kind: "failed",
    text: redact(text).slice(0, 4096),
  });
  const client = new Client(
    { name: "Runhall", version: "1" },
    {
      extensions: [{ id: extension, setup() {} }],
      versionNegotiation: { mode: "auto" },
      inputRequired: { autoFulfill: false },
    },
  );
  const cancel = new AbortController();
  const signal = AbortSignal.any([stop, cancel.signal]);
  let timeout = setTimeout(() => cancel.abort(), setup.limits.discovery);
  let sent = false;
  let bytes = 0;
  let refused: Refused | undefined;
  let answer: Outcome | undefined;
  const transport = new StreamableHTTPClientTransport(new URL(address), {
    fetch: async (url, init) => {
      if (new URL(url).href !== address) {
        throw new Problem("server_unavailable");
      }
      const headers = new Headers(init?.headers);
      for (const [name, value] of Object.entries(custom)) {
        headers.set(name, value);
      }
      if (token) {
        headers.set("Authorization", "Bearer " + token);
      }
      const method =
        typeof init?.body === "string"
          ? z.object({ method: z.string().optional() }).parse(JSON.parse(init.body)).method
          : null;
      const sending = method === "tools/call";
      if (sending) {
        if (!beforeSend || sent || !(await beforeSend())) {
          throw new Problem("changed_elsewhere");
        }
        signal.throwIfAborted();
        sent = true;
        clearTimeout(timeout);
        timeout = setTimeout(() => cancel.abort(), setup.limits.toolTotal);
        bytes = 0;
      }
      if (method === "resources/read") {
        bytes = 0;
      }
      const response = await setup.toolFetch(url, {
        ...init,
        headers,
        signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]),
      });
      const { status } = response;
      if (sending && status >= 400 && status < 500) {
        answer = failure("HTTP " + status);
        const reason = await errorText(response).catch(() => "");
        if (reason) {
          answer = failure(reason);
        }
      }
      // A legacy session can also open a side stream. Only the matching POST decides the call.
      if (
        (sending || (!sent && method && !method.startsWith("notifications/"))) &&
        (status === 401 || status === 403)
      ) {
        const challenge = response.headers.get("www-authenticate") ?? "";
        refused = new Refused(status, redact(challenge).slice(0, 8192), answer ?? null);
        await response.body?.cancel().catch(() => undefined);
        throw refused;
      }
      if (sending && status >= 400) {
        await response.body?.cancel().catch(() => undefined);
        throw new Problem("server_unavailable");
      }
      if (!response.body) {
        return response;
      }
      const body = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > (method === "resources/read" ? resourceLimit : MAX_BYTES)) {
              throw new Problem("server_unavailable");
            }
            controller.enqueue(chunk);
          },
        }),
      );
      return new Response(body, { status: response.status, headers: response.headers });
    },
  });
  try {
    await client.connect(transport, { signal });
    const supportsSkills =
      client.getProtocolEra() === "modern" &&
      !!client.getServerCapabilities()?.extensions?.[extension];
    const result = await work({
      client,
      signal,
      supportsSkills,
      redact,
      afterSend(error) {
        if (!sent || refused?.answer) {
          throw error;
        }
        return (
          answer ?? (ProtocolError.isInstance(error) ? failure(error.message) : unknownOutcome)
        );
      },
    });
    if (refused) {
      throw refused;
    }
    return result;
  } catch (error) {
    if (refused) {
      throw refused;
    }
    if (isProblem(error)) {
      throw error;
    }
    throw new Problem("server_unavailable");
  } finally {
    clearTimeout(timeout);
    cancel.abort();
    await client.close().catch(() => undefined);
  }
}

async function listTools({ client, signal, redact }: Session) {
  const tools = new Map<string, Tool>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    if (seen.size >= 128 || seen.has(cursor ?? "")) {
      throw new Problem("server_unavailable");
    }
    seen.add(cursor ?? "");
    const page = await client.request(
      { method: "tools/list", params: cursor ? { cursor } : {} },
      { signal },
    );
    for (const tool of page.tools) {
      const definition = JSON.stringify(tool);
      if (tools.size >= 16_384 || tools.has(tool.name) || redact(definition) !== definition) {
        throw new Problem("server_unavailable");
      }
      tools.set(tool.name, tool);
    }
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return tools;
}

export function listCatalog(setup: Setup, server: Server, token: string | null, stop: AbortSignal) {
  return session(setup, server, token, stop, {}, async (context) => {
    const tools = await listTools(context);
    const { client, signal, supportsSkills, redact } = context;
    const listed = supportsSkills
      ? await listServerSkills(client, signal, redact).catch((error: unknown) => {
          if (isRefused(error)) {
            throw error;
          }
          return {
            skills: [],
            skillProblem: "The server could not list its skills. Refresh its account to try again.",
          };
        })
      : { skills: [], skillProblem: null };
    return catalog.parse({ tools: [...tools.values()].map(describe), ...listed });
  });
}

export function readSkillFile(
  setup: Setup,
  server: Server,
  token: string | null,
  stop: AbortSignal,
  resource: Resource,
) {
  return session(
    setup,
    server,
    token,
    stop,
    // JSON can encode a single byte as a six-character Unicode escape.
    { resourceLimit: resource.size * 6 + 65_536 },
    async ({ supportsSkills, client, signal, redact }) => {
      if (!supportsSkills) {
        throw new Problem("server_unavailable");
      }
      const result = await client.readResource({ uri: resource.uri }, { signal });
      const [file] = result.contents;
      if (!file || file.uri !== resource.uri || result.contents.length !== 1) {
        throw new Problem("server_unavailable");
      }
      const content = "text" in file ? Buffer.from(file.text) : Buffer.from(file.blob, "base64");
      const text = content.toString();
      if (redact(text) !== text) {
        throw new Problem("server_unavailable");
      }
      return content;
    },
  );
}

export function callTool(
  setup: Setup,
  server: Server,
  token: string | null,
  stop: AbortSignal,
  call: Call,
): Promise<Outcome> {
  return session<Outcome>(
    setup,
    server,
    token,
    stop,
    { beforeSend: call.beforeSend },
    async (context) => {
      const tools = await listTools(context);
      const { client, signal, redact, afterSend } = context;
      const tool = tools.get(call.name);
      if (!tool || describe(tool).fingerprint !== call.fingerprint) {
        return { kind: "blocked", text: "Not sent. This tool changed or is no longer available." };
      }
      const invalid = invalidInput(schema.parse(tool.inputSchema), call.input);
      if (invalid) {
        return { kind: "blocked", text: redact(invalid) };
      }
      let last = -1;
      const idle = new AbortController();
      const silence = setTimeout(() => idle.abort(), setup.limits.toolSilence);
      try {
        const result = await client.callTool(
          { name: call.name, arguments: call.input },
          {
            signal: AbortSignal.any([signal, idle.signal]),
            toolDefinition: tool,
            timeout: setup.limits.toolTotal,
            onprogress: ({ progress }) => {
              if (progress > last) {
                last = progress;
                silence.refresh();
                call.progress?.(progress);
              }
            },
          },
        );
        return output(result, redact);
      } catch (error) {
        return afterSend(error);
      } finally {
        clearTimeout(silence);
      }
    },
  );
}

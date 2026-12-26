import { createHash } from "node:crypto";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Tool, CallToolResult } from "@modelcontextprotocol/client";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";
import { z } from "zod";
import { Problem, isProblem } from "./problem.ts";
import type { Runtime } from "./runtime.ts";
import { scopesOf } from "./tool-oauth.ts";

const MAX_BYTES = 10 * 1024 * 1024;
export const catalog = z.array(
  z.object({
    name: z.string().min(1).max(256),
    description: z.string(),
    readOnly: z.boolean(),
    fingerprint: z.string().length(64),
  }),
);
export type ToolInput = Record<string, z.infer<ReturnType<typeof z.json>>>;

class Refused extends Error {
  override readonly name = "Refused";
  scopes: Array<string>;
  constructor(scopes: Array<string>) {
    super("Reconnect this account.");
    this.scopes = scopes;
  }
}

export const isRefused = (error: unknown): error is Refused =>
  error instanceof Error && error.name === "Refused";

function describe(tool: Tool) {
  const definition = JSON.stringify(tool, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : Number(a > b))))
      : value,
  );
  return {
    name: tool.name,
    description: tool.description ?? "",
    readOnly: tool.annotations?.readOnlyHint === true,
    fingerprint: createHash("sha256").update(definition).digest("hex"),
  };
}

export type Outcome =
  | { kind: "failed" | "unknown" | "blocked"; text: string }
  | { kind: "success"; text: string; truncated: boolean };

export const unknownOutcome: Outcome = {
  kind: "unknown",
  text: "This call was sent, but no answer came back. It may have worked. Do not send it again. Look for its effect or tell the person.",
};

function output(result: CallToolResult, token: string | null): Outcome {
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
    return "[Binary data omitted]";
  });
  if (result.structuredContent !== undefined) {
    parts.unshift(JSON.stringify(result.structuredContent));
  }
  const raw = parts.join("\n");
  const text = token ? raw.replaceAll(token, "[redacted]") : raw;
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

interface Call {
  name: string;
  fingerprint: string;
  input: ToolInput;
  beforeSend: () => Promise<boolean>;
  progress?: (value: number) => void;
}

async function withServer(
  runtime: Runtime,
  address: string,
  token: string | null,
  stop: AbortSignal,
  call?: Call,
) {
  const client = new Client(
    { name: "Runhall", version: "1" },
    { versionNegotiation: { mode: "auto" }, inputRequired: { autoFulfill: false } },
  );
  const cancel = new AbortController();
  const signal = AbortSignal.any([stop, cancel.signal]);
  let timeout = setTimeout(() => cancel.abort(), runtime.limits.discovery);
  let sent = false;
  let bytes = 0;
  let refused: Refused | undefined;
  const transport = new StreamableHTTPClientTransport(new URL(address), {
    fetch: async (url, init) => {
      if (new URL(url).href !== address) {
        throw new Problem("server_unavailable");
      }
      const headers = new Headers(init?.headers);
      if (token) {
        headers.set("Authorization", "Bearer " + token);
      }
      const method =
        typeof init?.body === "string"
          ? z.object({ method: z.string().optional() }).parse(JSON.parse(init.body)).method
          : null;
      if (method === "tools/call") {
        if (!call || sent || !(await call.beforeSend())) {
          throw new Problem("changed_elsewhere");
        }
        signal.throwIfAborted();
        sent = true;
        bytes = 0;
      }
      const response = await runtime.toolFetch(url, {
        ...init,
        headers,
        signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]),
      });
      if ([401, 403].includes(response.status)) {
        const scopes = /\bscope="([^"]+)"/iu.exec(
          response.headers.get("www-authenticate") ?? "",
        )?.[1];
        refused = new Refused(token && scopes?.includes(token) ? [] : scopesOf(scopes ?? null));
        await response.body?.cancel();
        throw refused;
      }
      if (!response.body) {
        return response;
      }
      const body = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > MAX_BYTES) {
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
        if (
          tools.size >= 16_384 ||
          tools.has(tool.name) ||
          (token && JSON.stringify(tool).includes(token))
        ) {
          throw new Problem("server_unavailable");
        }
        tools.set(tool.name, tool);
      }
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    if (!call) {
      return { tools: catalog.parse([...tools.values()].map(describe)) };
    }
    const tool = tools.get(call.name);
    if (!tool || describe(tool).fingerprint !== call.fingerprint) {
      throw new Problem("changed_elsewhere");
    }
    const validator = new AjvJsonSchemaValidator().getValidator(
      z.record(z.string(), z.json()).parse(tool.inputSchema),
    );
    if (!validator(call.input).valid) {
      throw new Problem("invalid");
    }
    clearTimeout(timeout);
    timeout = setTimeout(() => cancel.abort(), runtime.limits.toolTotal);
    let last = -1;
    const silence = setTimeout(() => cancel.abort(), runtime.limits.toolSilence);
    try {
      const result = await client.callTool(
        { name: call.name, arguments: call.input },
        {
          signal,
          toolDefinition: tool,
          timeout: runtime.limits.toolTotal,
          onprogress: ({ progress }) => {
            if (progress > last) {
              last = progress;
              silence.refresh();
              call.progress?.(progress);
            }
          },
        },
      );
      return { outcome: output(result, token) };
    } finally {
      clearTimeout(silence);
    }
  } catch (error) {
    if (refused) {
      throw refused;
    }
    if (sent) {
      return { outcome: unknownOutcome };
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

export async function discoverTools(
  runtime: Runtime,
  address: string,
  token: string | null,
  signal: AbortSignal,
) {
  const result = await withServer(runtime, address, token, signal);
  if (!result.tools) {
    throw new Problem("server_unavailable");
  }
  return result.tools;
}
export async function sendTool(
  runtime: Runtime,
  address: string,
  token: string | null,
  signal: AbortSignal,
  call: Call,
): Promise<Outcome> {
  const result = await withServer(runtime, address, token, signal, call);
  return result.outcome ?? unknownOutcome;
}

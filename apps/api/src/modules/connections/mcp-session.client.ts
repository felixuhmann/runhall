import { serverHeaders } from "@company/shared";
import { Client, ProtocolError, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";
import { Problem, isProblem } from "../../platform/problem.ts";
import { openKey } from "../../platform/sealed-key.ts";
import type { ModelFetch } from "../models/endpoint.client.ts";
import type { RUN_LIMITS } from "../runs/limits.rules.ts";
import { UNKNOWN } from "../runs/requests.text.ts";
import { beginningOf } from "./connected-tools.rules.ts";

const MAX_BYTES = 10 * 1024 * 1024;
const extension = "io.modelcontextprotocol/skills";

/** What a session with a server needs of this installation. */
export interface Setup {
  toolFetch: ModelFetch;
  encryptionSecret: string;
  limits: Pick<typeof RUN_LIMITS, "discovery" | "toolTotal" | "toolSilence">;
}
/** A server of a workspace. Its headers are sealed for this place. */
export interface Server {
  workspaceId: string;
  id: string;
  address: string;
  headers: string;
}

export const headerPlace = ({ workspaceId, id, address }: Omit<Server, "headers">) => ({
  workspaceId,
  connectionId: id,
  address: "headers:" + address,
});

export const isRefused = (error: unknown): error is Refused =>
  error instanceof Error && error.name === "Refused";
export class Refused extends Error {
  override readonly name = "Refused";
  constructor(
    readonly status: number,
    readonly challenge: string,
    readonly answer: Outcome | null,
  ) {
    super("Sign in again.");
  }
}

/** Nothing was sent. `why` is for code, and `text` for the model and for people. */
export interface Blocked {
  kind: "blocked";
  /** `changed` is the tool or its account. */
  why: "changed" | "invalid_input" | "sign_in_failed" | "unavailable" | "stopped";
  text: string;
}
export const blocked = (why: Blocked["why"], text: string): Blocked => ({
  kind: "blocked",
  why,
  text,
});
export type Outcome =
  | { kind: "failed" | "unknown"; text: string }
  | Blocked
  | {
      kind: "success";
      text: string;
      truncated: boolean;
      /** The same in its parts: the data, and the blocks that it was sent in. */
      shown: { data: string | null; blocks: Array<string> };
    };

const unknownOutcome: Outcome = {
  kind: "unknown",
  text: UNKNOWN,
};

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

export interface Session {
  client: Client;
  signal: AbortSignal;
  supportsSkills: boolean;
  redact: (text: string) => string;
  afterSend: (error: unknown) => Outcome;
}

const methodOf = (body: unknown) =>
  typeof body === "string"
    ? z.object({ method: z.string().optional() }).parse(JSON.parse(body)).method
    : null;

/** Takes the secrets out of a text, also as JSON writes them. */
function redactor(secrets: Array<string>) {
  const encoded = secrets.map((secret) => JSON.stringify(secret).slice(1, -1));
  const sensitive = [...new Set([...encoded, ...secrets])];
  return (value: string) =>
    sensitive.reduce((text, secret) => text.replaceAll(secret, "[redacted]"), value);
}

interface Rules {
  /** Whether the one call of this session may still go out. Without it, none does. */
  beforeSend?: () => Promise<boolean>;
  /** Bytes that the answer to one read of a resource may have. */
  resourceLimit?: number;
}

/** What the SDK wants to send, where ours count more. */
function withOurs(given: RequestInit["headers"], ours: Record<string, string>) {
  const all = new Headers(given);
  for (const [name, value] of Object.entries(ours)) {
    all.set(name, value);
  }
  return all;
}

/** The requests of one session, with their limits. They remember what became of the call. */
function openWire(
  { toolFetch, limits }: Setup,
  { address, headers }: { address: string; headers: Record<string, string> },
  redact: (text: string) => string,
  stop: AbortSignal,
  { beforeSend, resourceLimit = 0 }: Rules,
) {
  const cancel = new AbortController();
  const signal = AbortSignal.any([stop, cancel.signal]);
  const endAfter = (time: number) => setTimeout(() => cancel.abort(), time);
  let timeout = endAfter(limits.discovery);
  let bytes = 0;
  const call: { isSent: boolean; answer: Outcome | null; refused: Refused | null } = {
    isSent: false,
    answer: null,
    refused: null,
  };
  const failure = (text: string): Outcome => ({
    kind: "failed",
    text: beginningOf(redact(text), 4096),
  });

  async function beginCall() {
    if (!beforeSend || call.isSent || !(await beforeSend())) {
      throw new Problem("changed_elsewhere");
    }
    signal.throwIfAborted();
    call.isSent = true;
    clearTimeout(timeout);
    timeout = endAfter(limits.toolTotal);
    bytes = 0;
  }

  async function checkStatus(response: Response, method: string | null | undefined) {
    const { status } = response;
    const isCall = method === "tools/call";
    if (isCall && status >= 400 && status < 500) {
      call.answer = failure("HTTP " + status);
      const reason = await errorText(response).catch(() => "");
      if (reason) {
        call.answer = failure(reason);
      }
    }
    // A legacy session can also open a side stream. Only the matching POST decides the call.
    const decides = isCall || (!call.isSent && method && !method.startsWith("notifications/"));
    if (decides && (status === 401 || status === 403)) {
      const challenge = response.headers.get("www-authenticate") ?? "";
      call.refused = new Refused(status, redact(challenge).slice(0, 8192), call.answer);
      await response.body?.cancel().catch(() => undefined);
      throw call.refused;
    }
    if (isCall && status >= 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new Problem("server_unavailable");
    }
  }

  /** Counts all answers together, except that a call and each read of a resource begin again. */
  const limited = ({ body, status, headers: received }: Response, limit: number) =>
    new Response(
      body?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > limit) {
              throw new Problem("server_unavailable");
            }
            controller.enqueue(chunk);
          },
        }),
      ),
      { status, headers: received },
    );

  const send = async (url: string | URL, init?: RequestInit) => {
    if (new URL(url).href !== address) {
      throw new Problem("server_unavailable");
    }
    const method = methodOf(init?.body);
    const isRead = method === "resources/read";
    if (method === "tools/call") {
      await beginCall();
    } else if (isRead) {
      bytes = 0;
    }
    const response = await toolFetch(url, {
      ...init,
      headers: withOurs(init?.headers, headers),
      signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]),
    });
    await checkStatus(response, method);
    return response.body ? limited(response, isRead ? resourceLimit : MAX_BYTES) : response;
  };

  return {
    call,
    signal,
    failure,
    send,
    end() {
      clearTimeout(timeout);
      cancel.abort();
    },
  };
}

/** Connects, does the work and leaves. At most one call goes out, and none a second time. */
export async function session<T>(
  setup: Setup,
  server: Server,
  token: string | null,
  stop: AbortSignal,
  rules: Rules,
  work: (session: Session) => Promise<T>,
): Promise<T> {
  const { address } = server;
  const opened = openKey(setup.encryptionSecret, headerPlace(server), server.headers);
  if (!opened) {
    throw new Problem("sign_in_failed");
  }
  const custom = serverHeaders.parse(JSON.parse(opened));
  const redact = redactor([...Object.values(custom), ...(token ? [token] : [])]);
  const headers = { ...custom, ...(token && { Authorization: "Bearer " + token }) };
  const client = new Client(
    { name: "Runhall", version: "1" },
    {
      extensions: [{ id: extension, setup() {} }],
      versionNegotiation: { mode: "auto" },
      inputRequired: { autoFulfill: false },
    },
  );
  const wire = openWire(setup, { address, headers }, redact, stop, rules);
  const { call, signal, failure } = wire;
  try {
    const transport = new StreamableHTTPClientTransport(new URL(address), { fetch: wire.send });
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
        if (!call.isSent || call.refused?.answer) {
          throw error;
        }
        return (
          call.answer ?? (ProtocolError.isInstance(error) ? failure(error.message) : unknownOutcome)
        );
      },
    });
    if (call.refused) {
      throw call.refused;
    }
    return result;
  } catch (error) {
    if (call.refused) {
      throw call.refused;
    }
    throw isProblem(error) ? error : new Problem("server_unavailable");
  } finally {
    wire.end();
    await client.close().catch(() => undefined);
  }
}

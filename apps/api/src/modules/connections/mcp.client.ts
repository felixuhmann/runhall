import { createHash } from "node:crypto";
import type { Tool, CallToolResult } from "@modelcontextprotocol/client";
import { z } from "zod";
import { Problem } from "../../platform/problem.ts";
import { isStorable } from "../../platform/stored-json.ts";
import { filesOf, manifest } from "../skills/server-skills.schemas.ts";
import type { Manifest, Resource } from "../skills/server-skills.schemas.ts";
import { beginningOf, invalidInput } from "./connected-tools.rules.ts";
import { schema, catalog } from "./connections.schemas.ts";
import type { ToolInput } from "./connections.schemas.ts";
import { blocked, isRefused, session } from "./mcp-session.client.ts";
import type { Outcome, Server, Session, Setup } from "./mcp-session.client.ts";

const pageSchema = z.object({
  ttlMs: z.number(),
  cacheScope: z.enum(["private", "public"]),
  skills: z.array(z.unknown()),
  nextCursor: z.string().optional(),
});

/** Every page of a list, unless the server repeats itself or never ends. */
async function* pages<Page extends { nextCursor?: string | undefined }>(
  read: (params: { cursor?: string }) => Promise<Page>,
) {
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    if (seen.size >= 128 || seen.has(cursor ?? "")) {
      throw new Problem("server_unavailable");
    }
    seen.add(cursor ?? "");
    const page = await read(cursor ? { cursor } : {});
    yield page;
    cursor = page.nextCursor;
  } while (cursor !== undefined);
}

async function listServerSkills({ client, signal, redact }: Session) {
  const skills: Array<Manifest> = [];
  let skillProblem = null;
  const uris = new Set<string>();
  const read = (params: { cursor?: string }) =>
    client.request({ method: "skills/list", params }, pageSchema, { signal });
  for await (const page of pages(read)) {
    for (const entry of page.skills) {
      try {
        const skill = manifest.parse(entry);
        const raw = JSON.stringify(skill);
        if (uris.has(skill.uri) || redact(raw) !== raw || !isStorable(skill)) {
          throw new Error("Invalid skill");
        }
        filesOf(skill);
        uris.add(skill.uri);
        skills.push(skill);
      } catch {
        skillProblem = "Some skills have incomplete, dynamic or invalid file lists.";
      }
    }
  }
  return { skills, skillProblem };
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
    description: beginningOf(tool.description ?? "", 1000),
    inputSchema: tool.inputSchema,
    readOnly: tool.annotations?.readOnlyHint === true,
    fingerprint: createHash("sha256").update(definition).digest("hex"),
  };
}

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
  const clean = (text: string) => redact(text).replaceAll("\0", "").toWellFormed();
  const { structuredContent } = result;
  const shown = {
    data: structuredContent === undefined ? null : clean(JSON.stringify(structuredContent)),
    blocks: parts.map(clean),
  };
  const text = [...(shown.data === null ? [] : [shown.data]), ...shown.blocks].join("\n");
  const truncated = Buffer.byteLength(text) > 1024 * 1024;
  const body = truncated
    ? Buffer.from(text)
        .subarray(0, 1024 * 1024 - 32)
        .toString() + "\n[Response cut short]"
    : text;
  return result.isError
    ? { kind: "failed", text: body }
    : { kind: "success", text: body, truncated, shown };
}

interface Call {
  name: string;
  fingerprint: string;
  input: ToolInput;
  beforeSend: () => Promise<boolean>;
  progress?: (value: number) => void;
}

async function listTools({ client, signal, redact }: Session) {
  const tools = new Map<string, Tool>();
  const read = (params: { cursor?: string }) =>
    client.request({ method: "tools/list", params }, { signal });
  for await (const page of pages(read)) {
    for (const tool of page.tools) {
      const definition = JSON.stringify(tool);
      if (tools.size >= 16_384 || tools.has(tool.name) || redact(definition) !== definition) {
        throw new Problem("server_unavailable");
      }
      tools.set(tool.name, tool);
    }
  }
  return tools;
}

export function listCatalog(setup: Setup, server: Server, token: string | null, stop: AbortSignal) {
  return session(setup, server, token, stop, {}, async (context) => {
    const tools = await listTools(context);
    const listed = context.supportsSkills
      ? await listServerSkills(context).catch((error: unknown) => {
          if (isRefused(error)) {
            throw error;
          }
          return {
            skills: [],
            skillProblem: "The server could not list its skills. Refresh its account to try again.",
          };
        })
      : { skills: [], skillProblem: null };
    const found = { tools: [...tools.values()].map(describe), ...listed };
    // Only descriptions were made to fit. With another name or schema a call would not be the same.
    if (!isStorable(found)) {
      throw new Problem("server_unavailable");
    }
    return catalog.parse(found);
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
        return blocked("changed", "Not sent. This tool changed or is no longer available.");
      }
      const invalid = invalidInput(schema.parse(tool.inputSchema), call.input);
      if (invalid) {
        return blocked("invalid_input", redact(invalid));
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

import { createHash } from "node:crypto";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";
import { z } from "zod";
import { storableText } from "../../platform/stored-json.ts";
import type { ToolInput } from "./connections.schemas.ts";

/** The beginning of what a server says, without half a letter at its end. PostgreSQL stores none. */
export const beginningOf = (text: string, length: number) =>
  storableText(text)
    .slice(0, length)
    .replace(/\p{Cs}$/u, "");

/** The same name in settings, cards, search and calls, even if discovery order changes. */
export function aliasOf(serverId: string, name: string) {
  const suffix = createHash("sha256")
    .update(serverId + name)
    .digest("hex")
    .slice(0, 20);
  return "mcp_" + name.replaceAll(/[^a-zA-Z0-9_-]/gu, "_").slice(0, 39) + "_" + suffix;
}

export const isConnected = (name: string) => /^mcp_[a-zA-Z0-9_-]+_[0-9a-f]{20}$/u.test(name);

/** Why a call is not sent, and null when its arguments fit. */
export function invalidInput(inputSchema: ToolInput, input: ToolInput) {
  try {
    const check = new AjvJsonSchemaValidator().getValidator(inputSchema)(input);
    return check.valid
      ? null
      : "Not sent. Invalid arguments. " + beginningOf(check.errorMessage ?? "", 1000);
  } catch {
    return "Not sent. The tool has an invalid input schema.";
  }
}

export const searchInput = z.object({
  query: z.string(),
  server: z.string().optional(),
  from: z.int().nonnegative().optional(),
});

interface Listed {
  alias: string;
  name: string;
  description: string;
  server: string;
  inputSchema: object;
}

const words = (value: string) =>
  value
    .replaceAll(/([a-z])([A-Z])/gu, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How well a tool fits what was asked for. 0 is not at all. */
function scoreOf(item: Listed, query: string, terms: Array<string>): number {
  if (item.alias === query) {
    return 4;
  }
  if (item.name === query) {
    return 3;
  }
  const name = words(item.name);
  if (terms.every((term) => name.includes(term))) {
    return 2;
  }
  const all = new Set([...name, ...words(item.description + " " + item.server)]);
  return terms.every((term) => all.has(term)) ? 1 : 0;
}

export function searchTools(
  tools: Array<Listed>,
  { query, server, from = 0 }: z.infer<typeof searchInput>,
) {
  const terms = words(query);
  const hits = tools
    .flatMap((item) => {
      if (server && item.server.toLowerCase() !== server.toLowerCase()) {
        return [];
      }
      const score = scoreOf(item, query, terms);
      return score ? [{ item, score }] : [];
    })
    .toSorted((a, b) => b.score - a.score || a.item.alias.localeCompare(b.item.alias));
  const next = from + 8;
  return {
    total: hits.length,
    ...(hits.length > next && { next }),
    tools: hits.slice(from, next).map(({ item }, index) => ({
      name: item.alias,
      server: item.server,
      tool: item.name,
      description: beginningOf(item.description, 200),
      ...(index === 0 && { inputSchema: item.inputSchema }),
    })),
  };
}

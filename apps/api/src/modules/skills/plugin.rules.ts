import { serverAddress } from "@company/shared";
import { z } from "zod";
import { fileBytes, SkillError } from "./files.rules.ts";
import type { SkillEntry } from "./files.rules.ts";

const plugin = z.looseObject({
  $schema: z
    .string()
    .regex(/^https:\/\/agent-plugins\.org\/schemas\/[^/]+\/plugin\.schema\.json$/u),
  name: z
    .string()
    .max(64)
    .regex(/^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/u),
});

const KNOWN_FIELDS = new Set([
  "$schema",
  "name",
  "displayName",
  "version",
  "description",
  "author",
  "license",
  "homepage",
  "repository",
  "privacyPolicyUrl",
  "termsOfServiceUrl",
  "keywords",
]);

/** What is left out, and why. */
export interface Skipped {
  path: string;
  reason: string;
}

/** The manifest at the top of these files. Null when they are no plugin. */
export function pluginRoot(entries: Array<SkillEntry>, skipped: Array<Skipped>) {
  const first = entries[0]?.path.split("/")[0];
  const prefix =
    first && entries.every(({ path }) => path.startsWith(first + "/")) ? first + "/" : "";
  const manifest = entries.find(({ path }) => path === prefix + "plugin.json");
  if (!manifest) {
    return null;
  }
  const bytes = fileBytes(manifest);
  let parsed;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    parsed = plugin.parse(JSON.parse(text));
    for (const key of Object.keys(parsed)) {
      if (!KNOWN_FIELDS.has(key)) {
        skipped.push({
          path: "plugin.json · " + key,
          reason: "Runhall only uses skills and MCP servers.",
        });
      }
    }
  } catch {
    throw new SkillError("Check the name, schema and JSON in plugin.json.");
  }
  const version = parsed.$schema.split("/")[4];
  if (version !== "1.0.0" && version !== "1.1.0") {
    throw new SkillError(
      `Plugin version ${version ?? "unknown"} is not supported. Link to its skills/ folder instead.`,
    );
  }
  return { prefix, name: parsed.name, version };
}

export type PluginRoot = NonNullable<ReturnType<typeof pluginRoot>>;

const serverEntry = z.strictObject({
  type: z.literal("streamable-http"),
  url: z
    .url()
    .refine((value) => !/[\s$\\{}]/u.test(value))
    .pipe(serverAddress),
});

function whyNot(value: unknown) {
  const { type, headers, url } = z
    .object({ type: z.unknown(), headers: z.unknown(), url: z.unknown() })
    .partial()
    .catch({})
    .parse(value);
  if (type === "stdio") {
    return "It runs as a local program. Runhall connects only to servers with an address.";
  }
  if (type !== "streamable-http") {
    return "Runhall connects only to Streamable HTTP servers.";
  }
  if (headers !== undefined) {
    return "It comes with fixed headers. Add it by hand under MCP servers and enter them there.";
  }
  const tooLong = serverAddress.safeParse(url).error?.issues.find(({ code }) => code === "too_big");
  return tooLong?.message ?? "Use a server URL without extra fields.";
}

/** Each kind of event that would start a program. */
export function skipHooks(
  entries: Array<SkillEntry>,
  { prefix }: PluginRoot,
  skipped: Array<Skipped>,
) {
  const file = entries.find(({ path }) => path === prefix + "hooks.json");
  if (!file) {
    return;
  }
  let events: Array<string> = [];
  try {
    const text = new TextDecoder().decode(fileBytes(file));
    events = Object.keys(z.object({ hooks: z.looseObject({}) }).parse(JSON.parse(text)).hooks);
  } catch {
    // Nothing here runs, so it only has to be named.
  }
  const paths = events.length ? events.map((event) => "hooks.json · " + event) : ["hooks.json"];
  skipped.push(...paths.map((path) => ({ path, reason: "Runhall does not run hooks." })));
}

export function pluginServers(
  entries: Array<SkillEntry>,
  root: PluginRoot,
  skipped: Array<Skipped>,
) {
  const servers = [];
  const manifest = entries.find(({ path }) => path === root.prefix + "mcp.json");
  if (!manifest) {
    return [];
  }
  let items;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(fileBytes(manifest));
    const parsed = z
      .strictObject({
        $schema: z.literal(`https://agent-plugins.org/schemas/${root.version}/mcp.schema.json`),
        mcpServers: z.record(z.string(), z.unknown()),
      })
      .parse(JSON.parse(text));
    items = Object.entries(parsed.mcpServers);
  } catch {
    skipped.push({ path: "mcp.json", reason: "Check the schema and server list." });
    return [];
  }
  for (const [name, value] of items) {
    const item = serverEntry.safeParse(value).data;
    const path = "mcp.json · " + name;
    if (!/^[a-zA-Z0-9._-]{1,80}$/u.test(name)) {
      skipped.push({
        path,
        reason: "Use up to 80 letters, numbers, dots, underscores or hyphens in a server name.",
      });
    } else if (!item) {
      skipped.push({ path, reason: whyNot(value) });
    } else if (servers.length >= 20) {
      skipped.push({ path, reason: "A plugin can add up to 20 servers." });
    } else {
      servers.push({ name, address: item.url });
    }
  }
  return servers;
}

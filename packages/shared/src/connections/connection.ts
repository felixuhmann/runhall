import { z } from "zod";
import { namedAgent, pluginName } from "../names.ts";
import { id, instant } from "../primitives.ts";

const label = z.string().trim().min(1).max(80);
const tool = z.object({ name: z.string().min(1).max(256), fingerprint: z.string().length(64) });
export const chosenTools = z.array(tool.extend({ serverId: id }));
export type ChosenTools = z.infer<typeof chosenTools>;

const toolOwner = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("me") }),
  z.object({ kind: z.literal("workspace") }),
  z.object({ kind: z.literal("agent"), agentId: id }),
]);
export type ToolOwner = z.infer<typeof toolOwner>;

const ADDRESS_LENGTH = 2048;
/** As it is saved, where one letter can take six characters. The limit counts those. */
export const serverAddress = z
  .url({ normalize: true })
  .max(
    ADDRESS_LENGTH,
    `Use an address of ${ADDRESS_LENGTH.toLocaleString("en")} characters or fewer.`,
  );
const server = z.object({ name: label, address: serverAddress });
const header = z
  .string()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9-]{0,63}$/u)
  .refine(
    (name) =>
      !/^(?:authorization|host|cookie|connection|content-.*|transfer-encoding|accept|origin|proxy-.*|mcp-.*)$/u.test(
        name,
      ),
  );
export const serverHeaders = z
  .record(
    header,
    z
      .string()
      .trim()
      .regex(/^[ -~]{1,4096}$/u),
  )
  .refine((headers) => Object.keys(headers).length <= 8);
/** `agentId` names the only agent that works with it. Null makes it one for every agent. */
export const serverInput = server.extend({ headers: serverHeaders, agentId: id.nullable() });
const accountTarget = z.object({ owner: toolOwner, revision: id.nullable() });
export const toolSignInInput = accountTarget.extend({
  label,
  requestId: id,
  returnTo: z.string().max(4096),
  method: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("key"),
      key: z
        .string()
        .trim()
        .regex(/^[!-~]{1,8192}$/u),
    }),
    z.object({
      kind: z.literal("discover"),
      clientId: z.string().trim().min(1).max(512).nullable(),
    }),
  ]),
});
export const accountAction = accountTarget.extend({
  revision: id,
  action: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("refresh") }),
    z.object({ kind: z.literal("revoke") }),
    z.object({ kind: z.literal("inherit"), workspaceRevision: id.nullable() }),
  ]),
});
export const toolSummary = tool.extend({
  description: z.string().max(1000),
  readOnly: z.boolean(),
});
const toolAccount = z.object({
  owner: toolOwner,
  revision: id,
  label,
  checkedAt: instant,
  status: z.enum(["ready", "reconnect"]),
  tools: z.array(toolSummary),
  skills: z.array(
    z.object({ name: z.string(), description: z.string(), requires: z.array(z.string()) }),
  ),
  skillProblem: z.string().nullable(),
});
export const mcpServer = server.extend({
  /** The one that brought it, or null for a server that someone added by hand. */
  plugin: pluginName.nullable(),
  /** The only one that works with it, or null for a server for every agent. */
  agent: namedAgent.nullable(),
  id,
  accounts: z.array(toolAccount),
  fallback: toolAccount.pick({ label: true, revision: true, status: true }).nullable(),
});
export const signInResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("connected") }),
  z.object({ kind: z.literal("authorize"), url: z.url().max(16_384) }),
  z.object({ kind: z.literal("key") }),
  z.object({ kind: z.literal("client") }),
]);
export const setToolsInput = z.object({ base: z.int().positive(), tools: chosenTools });
export type AccountTarget = z.infer<typeof accountTarget>;
export type SignInInput = z.infer<typeof toolSignInInput>;
export type AccountAction = z.infer<typeof accountAction>;
export type McpServer = z.infer<typeof mcpServer>;
export type ToolAccount = z.infer<typeof toolAccount>;
export type SignInResult = z.infer<typeof signInResult>;

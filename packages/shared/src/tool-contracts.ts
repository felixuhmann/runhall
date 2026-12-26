import { z } from "zod";

const id = z.uuid().toLowerCase();
const label = z.string().trim().min(1).max(80);
const tool = z.object({
  name: z.string().min(1).max(256),
  fingerprint: z.string().length(64),
  readOnly: z.boolean(),
});
export const chosenTools = z.array(tool.extend({ serverId: id, serverRevision: id }));
export type ChosenTools = z.infer<typeof chosenTools>;

export const toolOwner = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("me") }),
  z.object({ kind: z.literal("workspace") }),
  z.object({ kind: z.literal("agent"), agentId: id }),
]);
export type ToolOwner = z.infer<typeof toolOwner>;

export const serverInput = z.object({ name: label, address: z.url().max(2048) });
export const accountTarget = z.object({
  owner: toolOwner,
  serverRevision: id,
  revision: id.nullable(),
});
export const toolSignInInput = accountTarget.extend({
  label,
  requestId: id,
  method: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("key"),
      key: z
        .string()
        .trim()
        .regex(/^[!-~]{1,8192}$/u),
    }),
    z.object({ kind: z.literal("oauth"), clientId: z.string().trim().min(1).max(512).nullable() }),
    z.object({ kind: z.literal("none") }),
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
export const toolAccount = z.object({
  owner: toolOwner,
  revision: id,
  label,
  scopes: z.array(z.string()),
  checkedAt: z.iso.datetime(),
  status: z.enum(["ready", "reconnect"]),
  tools: z.array(tool.extend({ description: z.string() })),
});
export const toolServer = serverInput.extend({ id, revision: id, accounts: z.array(toolAccount) });
export const signInResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("connected") }),
  z.object({ kind: z.literal("authorize"), url: z.url(), scopes: z.array(z.string()) }),
]);
export const setToolsInput = z.object({ base: z.int().positive(), tools: chosenTools });
export type AccountTarget = z.infer<typeof accountTarget>;
export type SignInInput = z.infer<typeof toolSignInInput>;
export type AccountAction = z.infer<typeof accountAction>;
export type ToolServer = z.infer<typeof toolServer>;
export type ToolAccount = z.infer<typeof toolAccount>;
export type SignInResult = z.infer<typeof signInResult>;

/** In agent settings the server has either the person's account, or the agent's and its default. */
export function effectiveAccount(server: ToolServer) {
  return (
    server.accounts.find((item) => item.owner.kind !== "workspace") ??
    server.accounts.find((item) => item.owner.kind === "workspace")
  );
}

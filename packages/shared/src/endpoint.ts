import { z } from "zod";

interface Endpoint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: `/api/${string}`;
  input: z.ZodType;
  output: z.ZodType;
}
/** Those of one area, by name. */
export type Endpoints = Record<string, Endpoint>;

/** The names in a path, such as `pageId` in `/pages/:pageId`. */
export type PathParam<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParam<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;

export const nothing = z.null();
export const workspacePath = "/api/workspaces/:workspaceId";
export const conversationPath = `${workspacePath}/conversations/:conversationId` as const;
export const agentPath = `${workspacePath}/agents/:agentId` as const;

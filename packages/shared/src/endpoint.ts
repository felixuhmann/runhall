import { z } from "zod";
import { id } from "./primitives.ts";

/**
 * What goes in and out at one address. The names in `param` are those of the path. One without `json`
 * takes no JSON, though an upload sends the bytes of its file. One without `response` answers with something else than JSON.
 */
export interface Contract {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: `/api/${string}`;
  param?: z.ZodObject;
  json?: z.ZodType;
  response?: z.ZodType;
  /** One message of an answer that goes on, for a stream. */
  event?: z.ZodType;
}
/** Those of one thing, by what they do with it. */
export type Contracts = Record<string, Contract>;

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
/** A number that people count with, such as that of an issue. In an address it is text. */
export const countingNumber = z
  .string()
  .regex(/^[1-9]\d{0,8}$/u)
  .transform(Number);
export const inWorkspace = z.object({ workspaceId: id });
export const workspacePath = "/api/workspaces/:workspaceId";
export const conversationPath = `${workspacePath}/conversations/:conversationId` as const;
export const ofConversation = inWorkspace.extend({ conversationId: id });
export const agentPath = `${workspacePath}/agents/:agentId` as const;
export const ofAgent = inWorkspace.extend({ agentId: id });

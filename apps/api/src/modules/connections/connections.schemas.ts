import { toolSummary } from "@company/shared";
import { z } from "zod";
import { manifest } from "../skills/server-skills.schemas.ts";

export const schema = z
  .record(z.string(), z.json())
  .refine((value) => Buffer.byteLength(JSON.stringify(value)) <= 65_536);
export type ToolInput = z.infer<typeof schema>;
export const catalog = z.object({
  tools: z.array(toolSummary.extend({ inputSchema: schema })),
  skills: z.array(manifest),
  skillProblem: z.string().nullable(),
});

/** What people read of the tools, without their inputs. */
export const toolSummaries = z.array(toolSummary);

const connected = catalog.shape.tools.element.extend({
  serverId: z.uuid(),
  server: z.string(),
  label: z.string(),
  connectionId: z.uuid(),
  revision: z.uuid(),
  account: z.string(),
  alias: z.string(),
});
export type Connected = z.infer<typeof connected>;
const serverSkill = connected
  .pick({ serverId: true, server: true, connectionId: true, revision: true })
  .extend({
    name: z.string(),
    description: z.string(),
    manifest,
  });
export type ServerSkill = z.infer<typeof serverSkill>;
/** What a run has of connected tools, from its start on. */
export const snapshot = z.object({
  accounts: z.array(z.object({ name: z.string(), connected: z.boolean() })),
  tools: z.array(connected),
  skills: z.array(serverSkill),
  unavailable: z.array(z.string()),
});
/** What the model gives when it calls one of many tools by name. */
export const wrapper = z.object({ name: z.string(), arguments: z.record(z.string(), z.json()) });

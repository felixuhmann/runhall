import { toolSummary } from "@company/shared";
import { z } from "zod";
import { manifest } from "../skills/server-skills.schemas.ts";

export const schema = z
  .record(z.string(), z.json())
  .refine((value) => Buffer.byteLength(JSON.stringify(value)) <= 65_536);
export const catalog = z.object({
  tools: z.array(toolSummary.extend({ inputSchema: schema })),
  skills: z.array(manifest),
  skillProblem: z.string().nullable(),
});

export const connected = catalog.shape.tools.element.extend({
  serverId: z.uuid(),
  server: z.string(),
  label: z.string(),
  connectionId: z.uuid(),
  revision: z.uuid(),
  account: z.string(),
  alias: z.string(),
});
export const serverSkill = connected
  .pick({ serverId: true, server: true, connectionId: true, revision: true })
  .extend({
    name: z.string(),
    description: z.string(),
    manifest,
  });
export type ServerSkill = z.infer<typeof serverSkill>;

import { z } from "zod";
import { handedOver } from "../computers/computers.schemas.ts";

const assignment = z.object({
  agentId: z.uuid().optional(),
  title: z.string().trim().min(1).max(200),
  task: z.string().trim().min(1),
  files: handedOver,
});
export const assignments = z.object({ tasks: z.array(assignment).min(1).max(10) });
export type Assignments = z.infer<typeof assignments>;

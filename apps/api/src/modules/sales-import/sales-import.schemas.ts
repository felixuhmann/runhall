import { z } from "zod";

export const importedSales = z.object({
  did: z.enum(["imported", "undone"]),
  text: z.string(),
  importId: z.string(),
});
export type ImportedSales = z.infer<typeof importedSales>;

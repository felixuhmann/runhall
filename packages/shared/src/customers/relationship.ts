import { z } from "zod";

export const relationship = z.enum(["prospect", "customer", "former_customer", "partner", "other"]);
export type Relationship = z.infer<typeof relationship>;
export const relationshipName: Record<Relationship, string> = {
  prospect: "Prospect",
  customer: "Customer",
  former_customer: "Former customer",
  partner: "Partner",
  other: "Other",
};

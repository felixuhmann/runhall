import type { SalesKind } from "@company/shared";
import { customerViewName, customersPath, salesPath } from "@/features/customers/model/address";

export const trailTo = (workspaceId: string, kind: SalesKind) => [
  { label: "Sales", to: salesPath(workspaceId) },
  { label: customerViewName[kind].all, to: customersPath(workspaceId, kind) },
];

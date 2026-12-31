import type { SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { salesFieldsQuery } from "@/features/sales-fields/api/queries";
import { useShell } from "@/hooks/use-shell";

/** The fields that the team made for companies, contacts or deals, from the first to the last. */
export function useFields(kind: SalesKind) {
  const { workspace } = useShell();
  const query = useQuery(salesFieldsQuery(workspace.id));
  const { data } = query;
  return {
    query,
    fields: useMemo(() => data?.filter((it) => it.kind === kind) ?? [], [data, kind]),
  };
}

import { endpoints } from "@company/shared";
import type { PreviewImportInput } from "@company/shared";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

const importsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "sales-imports"];
export const importsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: importsKey(workspaceId),
    queryFn: ({ signal }) => call(endpoints.salesImports, { workspaceId }, null, signal),
  });
export const importQuery = (workspaceId: string, importId: string) =>
  queryOptions({
    queryKey: [...importsKey(workspaceId), importId],
    queryFn: ({ signal }) => call(endpoints.salesImport, { workspaceId, importId }, null, signal),
  });
/** What an import would do now. Another choice shows what the last one did until its answer is here. */
export const importPreviewQuery = (workspaceId: string, input: PreviewImportInput) =>
  queryOptions({
    queryKey: [...importsKey(workspaceId), "preview", input],
    queryFn: ({ signal }) => call(endpoints.previewImport, { workspaceId }, input, signal),
    placeholderData: keepPreviousData,
  });

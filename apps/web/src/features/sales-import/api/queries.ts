import { api } from "@company/shared";
import type { PreviewImportInput } from "@company/shared";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

const importsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "sales-imports"];
export const importsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: importsKey(workspaceId),
    queryFn: ({ signal }) => call(api.salesImports.list, { param: { workspaceId } }, { signal }),
  });
export const importQuery = (workspaceId: string, importId: string) =>
  queryOptions({
    queryKey: [...importsKey(workspaceId), importId],
    queryFn: ({ signal }) =>
      call(api.salesImports.read, { param: { workspaceId, importId } }, { signal }),
  });
/** What an import would do now. Another choice shows what the last one did until its answer is here. */
export const importPreviewQuery = (workspaceId: string, input: PreviewImportInput) =>
  queryOptions({
    queryKey: [...importsKey(workspaceId), "preview", input],
    queryFn: ({ signal }) =>
      call(api.salesImports.preview, { param: { workspaceId }, json: input }, { signal }),
    placeholderData: keepPreviousData,
  });

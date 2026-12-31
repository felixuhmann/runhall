import { api } from "@company/shared";
import type { CreateViewInput, UpdateViewInput } from "@company/shared";
import { useListChange } from "@/features/labels/api/mutations";
import { call } from "@/lib/api/call";

export const useCreateView = (workspaceId: string) =>
  useListChange(workspaceId, (input: CreateViewInput) =>
    call(api.views.create, { param: { workspaceId }, json: input }),
  );

export const useRenameView = (workspaceId: string, viewId: string) =>
  useListChange(workspaceId, (input: { name: string }) =>
    call(api.views.rename, { param: { workspaceId, viewId }, json: input }),
  );

export const useUpdateView = (workspaceId: string, viewId: string) =>
  useListChange(workspaceId, (input: UpdateViewInput) =>
    call(api.views.update, { param: { workspaceId, viewId }, json: input }),
  );

export const useDeleteView = (workspaceId: string, viewId: string) =>
  useListChange<null, void>(workspaceId, () =>
    call(api.views.delete, { param: { workspaceId, viewId } }),
  );

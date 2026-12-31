import { endpoints } from "@company/shared";
import type { CreateViewInput, UpdateViewInput } from "@company/shared";
import { useListChange } from "@/features/labels/api/mutations";
import { call } from "@/lib/api/call";

export const useCreateView = (workspaceId: string) =>
  useListChange(workspaceId, (input: CreateViewInput) =>
    call(endpoints.createView, { workspaceId }, input),
  );

export const useRenameView = (workspaceId: string, viewId: string) =>
  useListChange(workspaceId, (input: { name: string }) =>
    call(endpoints.renameView, { workspaceId, viewId }, input),
  );

export const useUpdateView = (workspaceId: string, viewId: string) =>
  useListChange(workspaceId, (input: UpdateViewInput) =>
    call(endpoints.updateView, { workspaceId, viewId }, input),
  );

export const useDeleteView = (workspaceId: string, viewId: string) =>
  useListChange<null, void>(workspaceId, () =>
    call(endpoints.deleteView, { workspaceId, viewId }, null),
  );

import { endpoints } from "@company/shared";
import type { ModelSettings, saveConnectionInput } from "@company/shared";
import type { z } from "zod";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

/** Adds a connection or changes it. It is tested before it is saved. */
export const useSaveConnection = (workspaceId: string, connectionId: string) =>
  useChange(workspaceId, (input: z.infer<typeof saveConnectionInput>) =>
    call(endpoints.saveConnection, { workspaceId, connectionId }, input),
  );

export const useRemoveConnection = (workspaceId: string, connectionId: string) =>
  useChange(workspaceId, () =>
    call(endpoints.removeConnection, { workspaceId, connectionId }, null),
  );

/** Adds a model if it passes its test. */
export const useAddModel = (workspaceId: string, connectionId: string) =>
  useChange(workspaceId, (name: string) =>
    call(endpoints.addModel, { workspaceId, connectionId }, { name }),
  );

export const useRemoveModel = (workspaceId: string, connectionId: string, name: string) =>
  useChange(workspaceId, () =>
    call(endpoints.removeModel, { workspaceId, connectionId }, { name }),
  );

export const useSetDefaultModel = (workspaceId: string) =>
  useChange(workspaceId, (input: NonNullable<ModelSettings["default"]>) =>
    call(endpoints.setDefaultModel, { workspaceId }, input),
  );

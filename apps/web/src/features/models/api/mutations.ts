import { api } from "@company/shared";
import type { ModelSettings, saveConnectionInput } from "@company/shared";
import type { z } from "zod";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

/**
 * Adds a connection or changes it. It is tested before it is saved. Takes a function, because the
 * cache keeps what a change is called with, and the key is secret.
 */
export const useSaveConnection = (workspaceId: string, connectionId: string) =>
  useChange(workspaceId, (input: () => z.infer<typeof saveConnectionInput>) =>
    call(api.models.saveConnection, { param: { workspaceId, connectionId }, json: input() }),
  );

export const useRemoveConnection = (workspaceId: string, connectionId: string) =>
  useChange(workspaceId, () =>
    call(api.models.removeConnection, { param: { workspaceId, connectionId } }),
  );

/** Adds a model if it passes its test. */
export const useAddModel = (workspaceId: string, connectionId: string) =>
  useChange(workspaceId, (name: string) =>
    call(api.models.add, { param: { workspaceId, connectionId }, json: { name } }),
  );

export const useRemoveModel = (workspaceId: string, connectionId: string, name: string) =>
  useChange(workspaceId, () =>
    call(api.models.remove, { param: { workspaceId, connectionId }, json: { name } }),
  );

export const useSetDefaultModel = (workspaceId: string) =>
  useChange(workspaceId, (input: NonNullable<ModelSettings["default"]>) =>
    call(api.models.setDefault, { param: { workspaceId }, json: input }),
  );

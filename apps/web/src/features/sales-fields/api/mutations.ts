import { api } from "@company/shared";
import type { ChangeSalesSettingsInput } from "@company/shared";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

/** Changes the stages, the fields and the currency, one after another. */
export const useChangeSettings = (workspaceId: string) =>
  useChange(
    workspaceId,
    (input: ChangeSalesSettingsInput) =>
      call(api.salesFields.changeSettings, { param: { workspaceId }, json: input }),
    `sales settings of ${workspaceId}`,
  );

type Deletion = Extract<
  ChangeSalesSettingsInput,
  { change: "deleteStage" | "deleteField" | "deleteChoice" }
>;

/** Deletes a stage, a field or one of its choices. This does not wait for other changes. */
export const useDeleteFromSettings = (workspaceId: string, input: Deletion) =>
  useChange(workspaceId, () =>
    call(api.salesFields.changeSettings, { param: { workspaceId }, json: input }),
  );

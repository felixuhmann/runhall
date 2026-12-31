import { api } from "@company/shared";
import type { ChangeSalesSettingsInput } from "@company/shared";
import { call } from "@/lib/api/call";
import { useChange, useConfirmedChange } from "@/lib/api/use-change";

const queueOf = (workspaceId: string) => `sales settings of ${workspaceId}`;

/** Changes the stages, the fields and the currency, one after another. */
export const useChangeSettings = (workspaceId: string) =>
  useChange(
    workspaceId,
    (input: ChangeSalesSettingsInput) =>
      call(api.salesFields.changeSettings, { param: { workspaceId }, json: input }),
    queueOf(workspaceId),
  );

type Deletion = Extract<
  ChangeSalesSettingsInput,
  { change: "deleteStage" | "deleteField" | "deleteChoice" }
>;

/** Deletes a stage, a field or one of its choices, after the changes before it. */
export const useDeleteFromSettings = <Input extends Deletion>(workspaceId: string, input: Input) =>
  useConfirmedChange(
    workspaceId,
    (json: Input) => call(api.salesFields.changeSettings, { param: { workspaceId }, json }),
    input,
    queueOf(workspaceId),
  );

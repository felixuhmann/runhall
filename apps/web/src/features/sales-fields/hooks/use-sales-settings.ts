import { can, endpoints } from "@company/shared";
import type { ChangeSalesSettingsInput } from "@company/shared";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

export const useIsSalesEditor = () => can(useShell().workspace.role, "workspace.edit");

export function useSettingsChange() {
  const { workspace } = useShell();
  return useChange(
    workspace.id,
    (input: ChangeSalesSettingsInput) =>
      call(endpoints.changeSalesSettings, { workspaceId: workspace.id }, input),
    `sales settings of ${workspace.id}`,
  );
}

export const describeRefusal = (error: unknown) =>
  codeOf(error) === "changed_elsewhere"
    ? "Someone else changed this meanwhile. Your change was not saved."
    : codeOf(error) === "not_found"
      ? "Someone deleted this meanwhile."
      : explain(error);

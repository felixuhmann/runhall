import { can } from "@company/shared";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export const useIsSalesEditor = () => can(useShell().workspace.role, "workspace.edit");

export function describeRefusal(error: unknown): string {
  const code = codeOf(error);
  if (code === "changed_elsewhere") {
    return "Someone else changed this meanwhile. Your change was not saved.";
  }
  return code === "not_found" ? "Someone deleted this meanwhile." : explain(error);
}

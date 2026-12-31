import { can } from "@company/shared";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export const useIsSalesEditor = () => can(useShell().workspace.role, "workspace.edit");

export const describeRefusal = (error: unknown) =>
  codeOf(error) === "changed_elsewhere"
    ? "Someone else changed this meanwhile. Your change was not saved."
    : codeOf(error) === "not_found"
      ? "Someone deleted this meanwhile."
      : explain(error);

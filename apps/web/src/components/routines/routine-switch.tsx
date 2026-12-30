import { endpoints } from "@company/shared";
import type { RoutineSummary } from "@company/shared";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { explain } from "@/lib/messages";
import { useChange } from "@/lib/queries";

/** Pauses a routine and resumes it. It moves at once, also before the change is saved. */
export function RoutineSwitch({
  routine: { id, name, state },
}: {
  routine: Pick<RoutineSummary, "id" | "name" | "state">;
}) {
  const { workspace } = useShell();
  const change = useChange(workspace.id, (isOn: boolean) =>
    call(
      endpoints.changeRoutine,
      { workspaceId: workspace.id, routineId: id },
      { change: isOn ? "resume" : "pause" },
    ),
  );
  return (
    <Switch
      aria-label={name}
      checked={change.isPending ? change.variables : state === "on"}
      onCheckedChange={(isOn) => {
        change.mutate(isOn, {
          onError: (error) => {
            toast.error(explain(error));
          },
        });
      }}
    />
  );
}

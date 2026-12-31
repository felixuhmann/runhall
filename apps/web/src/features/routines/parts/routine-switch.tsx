import { endpoints } from "@company/shared";
import type { RoutineSummary } from "@company/shared";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { useRoutineChange } from "@/features/routines/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";

/** Pauses a routine and resumes it. It moves at once, also before the change is saved. */
export function RoutineSwitch({
  routine: { id, name, state },
  isLast = false,
  onSwitch,
}: {
  routine: Pick<RoutineSummary, "id" | "name" | "state">;
  /** In a list whose rows move: whether someone switched this one last. It keeps the focus then. */
  isLast?: boolean;
  onSwitch?: () => void;
}) {
  const control = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // The focus is nowhere when the row went away with it, and not when someone moved on.
    if (isLast && document.activeElement === document.body) {
      control.current?.focus();
    }
  }, [isLast]);
  const { workspace } = useShell();
  const change = useRoutineChange(workspace.id, (isOn: boolean) =>
    call(
      endpoints.changeRoutine,
      { workspaceId: workspace.id, routineId: id },
      { change: isOn ? "resume" : "pause" },
    ),
  );
  return (
    <Switch
      ref={control}
      aria-label={name}
      checked={change.isPending ? change.variables : state === "on"}
      onCheckedChange={(isOn) => {
        onSwitch?.();
        change.mutate(isOn, {
          onError: (error) => {
            toast.error(explain(error));
          },
        });
      }}
    />
  );
}

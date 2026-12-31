import type { RoutineSummary } from "@company/shared";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { useSwitch } from "@/features/routines/api/mutations";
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
  const change = useSwitch(id);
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

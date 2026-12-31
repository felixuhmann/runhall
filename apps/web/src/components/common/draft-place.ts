import { createContext, useContext, useId, useMemo } from "react";
import { NOWHERE } from "@/lib/leaving";

/** Where what someone writes here belongs to. A `LeaveGuard` reads it. */
export const DraftPlace = createContext(NOWHERE);

/** The place inside a dialog, which asks about its own drafts before it closes. */
export function useDialogPlace() {
  const around = useContext(DraftPlace);
  const dialog = useId();
  return useMemo(() => ({ ...around, dialog }), [around, dialog]);
}

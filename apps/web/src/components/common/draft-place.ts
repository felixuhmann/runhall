import { createContext, useContext, useId, useMemo } from "react";
import { NOWHERE } from "@/lib/leaving";

/** Where what someone writes here belongs to. A `LeaveGuard` reads it. */
export const DraftPlace = createContext(NOWHERE);

/** A dialog with the place inside it. It asks about the drafts there before it closes. */
export function useDialogPlace() {
  const around = useContext(DraftPlace);
  const id = useId();
  const place = useMemo(() => ({ ...around, dialogs: [...around.dialogs, id] }), [around, id]);
  return { id, place };
}

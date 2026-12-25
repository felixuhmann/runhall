import { useEffect, useRef } from "react";
import { useBlocker } from "react-router";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { guardLeaving } from "@/lib/leaving";

/** Asks before an unsaved draft is lost: on links, Back, signing out and closing the window. */
export function LeaveGuard() {
  const dialog = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const leave = useRef<() => void>(null);
  const { state, proceed, reset } = useBlocker(
    ({ currentLocation: from, nextLocation: to }) =>
      from.pathname + from.search !== to.pathname + to.search,
  );
  useEffect(() => {
    const open = (next: () => void) => {
      leave.current = next;
      dialog.current?.showModal();
      stay.current?.focus();
    };
    if (state === "blocked") {
      open(proceed);
    }
    return guardLeaving((next) => {
      open(() => {
        dialog.current?.close();
        next();
      });
    });
  }, [state, proceed]);

  return (
    <Dialog
      ref={dialog}
      title="Leave without saving?"
      body="Your changes are not saved yet. If you leave, they are lost."
      onClose={() => reset?.()}
    >
      <div className="mt-6 flex flex-wrap gap-3">
        <Button ref={stay} onClick={() => dialog.current?.close()}>
          Keep editing
        </Button>
        <Button variant="danger" onClick={() => leave.current?.()}>
          Leave without saving
        </Button>
      </div>
    </Dialog>
  );
}

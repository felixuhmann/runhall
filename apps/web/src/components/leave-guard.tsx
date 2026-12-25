import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useBlocker } from "react-router";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { guardLeaving } from "@/lib/leaving";

interface Draft {
  isUnsaved: () => boolean;
  /** Resolves to whether everything is saved. */
  flush: () => Promise<boolean>;
  /** Sends the text of a window that closes. Returns whether that works. */
  saveLast: () => boolean;
}

/** For a draft that only its writer can save. */
const byHand: Draft = {
  isUnsaved: () => true,
  flush: () => Promise.resolve(false),
  saveLast: () => false,
};

/**
 * Keeps an unsaved draft from getting lost on links, Back, signing out and closing the window. It
 * saves the draft first when it can, and asks when that fails.
 */
export function LeaveGuard({ draft = byHand }: { draft?: Draft }) {
  const [isAsked, setIsAsked] = useState(false);
  const leave = useRef<() => void>(null);
  const { state, proceed, reset } = useBlocker(
    ({ currentLocation: from, nextLocation: to }) =>
      from.pathname + from.search !== to.pathname + to.search && draft.isUnsaved(),
  );
  const saveOrAsk = useEffectEvent(async (next: () => void) => {
    leave.current = next;
    if (await draft.flush()) {
      next();
    } else {
      setIsAsked(true);
    }
  });
  useEffect(
    () =>
      guardLeaving(
        (next) => {
          if (draft.isUnsaved()) {
            void saveOrAsk(next);
          } else {
            next();
          }
        },
        () => draft.saveLast(),
      ),
    [draft],
  );
  useEffect(() => {
    if (state === "blocked") {
      // It asks only after a save that failed.
      // oxlint-disable-next-line react/set-state-in-effect
      void saveOrAsk(proceed);
    }
  }, [state, proceed]);
  return (
    <AlertDialog
      open={isAsked}
      onOpenChange={() => {
        setIsAsked(false);
        reset?.();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes are not saved yet. If you leave, they are lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <Button
            variant="destructive"
            onClick={() => {
              setIsAsked(false);
              leave.current?.();
            }}
          >
            Leave without saving
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

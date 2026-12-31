import { LogOut } from "lucide-react";
import { useContext, useEffect, useId, useSyncExternalStore } from "react";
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
import {
  askToLeave,
  dropGuard,
  guardDraft,
  isUnsaved,
  questionFor,
  saveLast,
  subscribe,
} from "@/lib/leaving";
import type { Draft } from "@/lib/leaving";
import { DraftPlace } from "./draft-place.ts";

/**
 * Keeps what any `LeaveGuard` holds from getting lost on links, Back and closing the window. The app
 * has it once above all screens, because React Router asks only one blocker.
 */
export function LeaveBlocker() {
  const { state, proceed, reset } = useBlocker(
    ({ currentLocation: from, nextLocation: to }) =>
      from.pathname + from.search !== to.pathname + to.search && isUnsaved(),
  );
  useEffect(() => {
    if (state === "blocked") {
      askToLeave(proceed, reset);
    }
  }, [state, proceed, reset]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!saveLast()) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, []);
  return null;
}

/**
 * Names a draft that must not get lost. Leaving saves every draft on the screen first, and asks when
 * that fails for one of them. Place it inside the dialog whose words it holds.
 */
export function LeaveGuard({ draft }: { draft: Draft | undefined }) {
  const id = useId();
  const place = useContext(DraftPlace);
  const question = useSyncExternalStore(subscribe, () => questionFor(id));
  useEffect(() => {
    guardDraft(id, draft, place);
  }, [id, draft, place]);
  useEffect(
    () => () => {
      dropGuard(id);
    },
    [id],
  );
  return (
    <AlertDialog open={question !== null} onOpenChange={() => question?.stay()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes are not saved yet. If you leave, they are lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <Button variant="destructive" onClick={() => question?.leave()}>
            <LogOut aria-hidden data-icon="inline-start" />
            Leave without saving
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

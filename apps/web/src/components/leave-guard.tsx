import { useEffect, useRef, useState } from "react";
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

/** Asks before an unsaved draft is lost: on links, Back, signing out and closing the window. */
export function LeaveGuard() {
  const [isAsked, setIsAsked] = useState(false);
  const leave = useRef<() => void>(null);
  const { state, proceed, reset } = useBlocker(
    ({ currentLocation: from, nextLocation: to }) =>
      from.pathname + from.search !== to.pathname + to.search,
  );
  useEffect(
    () =>
      guardLeaving((next) => {
        leave.current = next;
        setIsAsked(true);
      }),
    [],
  );
  return (
    <AlertDialog
      open={isAsked || state === "blocked"}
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
              if (proceed) {
                proceed();
              } else {
                leave.current?.();
              }
            }}
          >
            Leave without saving
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

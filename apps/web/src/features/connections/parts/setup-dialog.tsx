import { Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { DraftPlace, useDialogPlace } from "@/components/common/draft-place";
import { ErrorText } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { explain } from "@/lib/api/explain";
import { formDraft } from "@/lib/leaving";

/**
 * A form in a dialog that asks before it throws away what someone entered. Whoever shows it holds
 * that text, because the fields are gone while it asks.
 */
export function SetupDialog({
  title,
  description,
  isUnsaved,
  isReady,
  save: { isPending, error },
  submit,
  onSubmit,
  close,
  next,
  children,
}: {
  title: string;
  description: string;
  isUnsaved: boolean;
  isReady: boolean;
  save: { isPending: boolean; error: Error | null };
  submit: { icon: LucideIcon; label: string };
  onSubmit: () => void;
  close: () => void;
  /** What comes after the form, once it is sent. */
  next?: ReactNode;
  /** The fields. */
  children: ReactNode;
}) {
  const [isAsking, setIsAsking] = useState(false);
  const [draft] = useState(formDraft);
  const { place } = useDialogPlace();
  const isGuarded = isUnsaved && !next;
  useEffect(() => draft.set(isGuarded), [draft, isGuarded]);
  const cancel = () => {
    if (isPending) {
      return;
    }
    if (!isAsking && isUnsaved) {
      setIsAsking(true);
    } else {
      close();
    }
  };
  const form = (
    <form
      className="grid grid-cols-1 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        // A skill can open this dialog from another form, including the message composer.
        event.stopPropagation();
        if (isReady && !isPending) {
          onSubmit();
        }
      }}
    >
      <fieldset className="grid min-w-0 grid-cols-1 gap-4 wrap-anywhere" disabled={isPending}>
        {children}
      </fieldset>
      {error ? <ErrorText>{explain(error)}</ErrorText> : null}
      <DialogFooter>
        <Button type="button" disabled={isPending} variant="outline" onClick={cancel}>
          Cancel
        </Button>
        <PendingButton type="submit" icon={submit.icon} pending={isPending} disabled={!isReady}>
          {submit.label}
        </PendingButton>
      </DialogFooter>
    </form>
  );
  return (
    <Dialog open disablePointerDismissal onOpenChange={cancel}>
      <DraftPlace value={place}>
        <LeaveGuard draft={draft} />
      </DraftPlace>
      <DialogContent className="max-h-svh overflow-y-auto" showCloseButton={!isPending}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
        </DialogHeader>
        {isAsking ? (
          <>
            <p>Discard what you entered?</p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsAsking(false)}>
                Keep editing
              </Button>
              <Button variant="destructive" onClick={close}>
                <Trash2 data-icon="inline-start" />
                Discard
              </Button>
            </DialogFooter>
          </>
        ) : (
          (next ?? form)
        )}
      </DialogContent>
    </Dialog>
  );
}

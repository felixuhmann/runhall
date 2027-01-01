import type { Thread } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { threadQuery } from "@/features/threads/api/queries";
import { nameOfThread } from "@/features/threads/model/threads";
import { AssignForm } from "@/features/threads/parts/forms/assign";
import { RenameForm } from "@/features/threads/parts/forms/rename";
import { SnoozeForm } from "@/features/threads/parts/forms/snooze";
import { ShareThreadDialog } from "@/features/threads/parts/share/share-dialog";
import { useOrganize } from "./use-organize.ts";

/** What about a thread takes more than one click. */
export type ThreadForm = keyof typeof forms | "share";

const forms = {
  rename: { title: "Rename thread", Form: RenameForm },
  snooze: { title: "Snooze until", Form: SnoozeForm },
  assign: { title: "Assign thread", Form: AssignForm },
};

interface DialogProps {
  workspaceId: string;
  /** The person who changes it. */
  userId: string;
  form: ThreadForm;
  thread: Thread;
  onClose: () => void;
  /** After it closed, once everything on the screen shows the change. */
  onSaved?: () => void;
  /** Where the focus goes afterwards, or false if whoever opens it sees to that. */
  finalFocus: false | (() => HTMLElement | null);
}

export const ThreadDialog = ({ form, ...props }: DialogProps) =>
  form === "share" ? <ShareThreadDialog {...props} /> : <ChangeDialog form={form} {...props} />;

/** Stays open until the change is saved, and says why it was not. */
function ChangeDialog({
  workspaceId,
  userId,
  form,
  thread: opened,
  onClose,
  onSaved,
  finalFocus,
}: DialogProps & { form: keyof typeof forms }) {
  const organize = useOrganize(workspaceId, { isForm: true });
  const latest = useQuery(threadQuery(workspaceId, opened.id));
  const [seen, setSeen] = useState(opened);
  const { title, Form } = forms[form];
  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!organize.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            <span className="line-clamp-2 wrap-anywhere">{nameOfThread(opened)}</span>
          </DialogDescription>
        </DialogHeader>
        <Form
          workspaceId={workspaceId}
          userId={userId}
          thread={seen}
          isPending={organize.isPending}
          error={organize.error}
          save={(change) => {
            organize.mutate(
              { thread: seen, change },
              {
                onSuccess: () => {
                  onClose();
                  onSaved?.();
                },
                // It says how the thread stands now, and saving again goes on from there.
                onError: () => {
                  void latest.refetch().then(({ data }) => {
                    setSeen(data ?? seen);
                  });
                },
              },
            );
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

import { toast } from "sonner";
import { useOrganizeThread } from "@/features/threads/api/mutations";
import { formatUntil } from "@/features/threads/model/snooze";
import { nameOfThread, UNDO_MS } from "@/features/threads/model/threads";
import { explainOrganize } from "@/features/threads/model/wording";

const tellWhy = (error: Error) => {
  toast.error(explainOrganize(error));
};

/**
 * Changes a thread for everyone in it and says so. Snoozing and settling offer Undo. A form shows
 * itself why it was refused.
 */
export function useOrganize(workspaceId: string, { isForm = false } = {}) {
  const undo = useOrganizeThread(workspaceId, { onError: tellWhy });
  return useOrganizeThread(workspaceId, {
    onOrganized: (thread, { thread: { place: before }, change: { action } }) => {
      if ((action === "snooze" || action === "settle") && thread.place.kind !== "active") {
        const { place } = thread;
        toast(place.kind === "snoozed" ? `Snoozed until ${formatUntil(place.until)}` : "Settled", {
          description: nameOfThread(thread),
          descriptionClassName: "line-clamp-1",
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () => {
              undo.mutate({
                thread,
                change: {
                  action: "undo",
                  snoozedUntil: before.kind === "snoozed" ? before.until : null,
                  base: thread.revision,
                },
              });
            },
          },
        });
      }
    },
    onError: (error) => {
      if (!isForm) {
        tellWhy(error);
      }
    },
  });
}

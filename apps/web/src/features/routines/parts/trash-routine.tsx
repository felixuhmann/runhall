import { TRASH_DAYS } from "@company/shared";
import type { ListedRoutine } from "@company/shared";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { useTrash } from "@/features/routines/api/mutations";

export function TrashRoutine({
  routine: { id, name, agent, isShared, answersIn },
  isOpen,
  onOpenChange,
  onDone,
}: {
  routine: ListedRoutine;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onDone: () => void;
}) {
  return (
    <Confirm
      icon={Trash2}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Move ${name} to Trash?`}
      body={`${
        isShared ? `It goes for everyone with access to ${agent.name}` : "It does not run any more"
      }${
        answersIn
          ? ". The thread where it answers stays, with a run that works there and all cards."
          : ", and a run that works or waits ends, unless someone wrote in it. The threads of runs that had something to say stay. The others are in its history."
      } You can restore the routine with its history for ${TRASH_DAYS} days. It does not run by itself then.`}
      action="Move to Trash"
      mutation={useTrash(id)}
      onDone={() => {
        toast.success(`${name} is in Trash.`);
        onDone();
      }}
    />
  );
}

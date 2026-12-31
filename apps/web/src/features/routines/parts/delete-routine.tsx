import type { ListedRoutine } from "@company/shared";
import { Trash2 } from "lucide-react";
import { Confirm } from "@/components/common/confirm";
import { useDelete } from "@/features/routines/api/routines";

export function DeleteRoutine({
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
  const remove = useDelete(id);
  return (
    <Confirm
      icon={Trash2}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Delete ${name}?`}
      body={`${
        isShared ? `It goes for everyone with access to ${agent.name}` : "It does not run any more"
      }${
        answersIn
          ? ". The thread where it answers stays, with a run that works there and all cards."
          : ", and a run that works or waits ends, unless someone wrote in it. The threads of runs that had something to say stay. The others can no longer be found."
      } You cannot undo this.`}
      action="Delete routine"
      mutation={remove}
      onDone={onDone}
    />
  );
}

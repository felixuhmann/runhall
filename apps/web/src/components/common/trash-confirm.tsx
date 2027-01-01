import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import type { Question } from "@/components/common/confirm";

/** Asks before something goes to Trash, and says when it is there. `body` is what happens to it. */
export const TrashConfirm = ({
  name,
  onDone,
  ...question
}: Pick<Question, "body" | "mutation"> & {
  name: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onDone?: (() => void) | undefined;
}) => (
  <Confirm
    {...question}
    icon={Trash2}
    title={`Move ${name} to Trash?`}
    action="Move to Trash"
    onDone={() => {
      toast.success(`${name} is in Trash.`);
      onDone?.();
    }}
  />
);

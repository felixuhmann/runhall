import { FormDialog } from "@/components/common/form-dialog";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NewAgentForm } from "@/features/agents/components/new-agent-form";
import type { NewAgentFormProps } from "@/features/agents/components/new-agent-form";

/** Closing it asks first once someone wrote something. */
export function NewAgentDialog({
  isOpen,
  onOpenChange,
  ...props
}: NewAgentFormProps & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <FormDialog
      isOpen={isOpen}
      onClose={() => {
        onOpenChange(false);
      }}
      className="sm:max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>{props.from ? "Copy as public agent" : "New agent"}</DialogTitle>
        <DialogDescription>
          {props.from
            ? `${props.from.name} stays private and keeps its threads. The copy works with roles of its own and starts without threads.`
            : "It knows how you want one kind of work done. Choose who it is for, and what it can read."}
        </DialogDescription>
      </DialogHeader>
      <NewAgentForm {...props} />
    </FormDialog>
  );
}

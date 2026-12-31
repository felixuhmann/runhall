import { Check } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";

/** The end of a form that stands on a screen. It says whether something in it is not saved. */
export const SaveBar = ({
  action,
  isUnsaved,
  isPending,
}: {
  action: string;
  isUnsaved: boolean;
  isPending: boolean;
}) => (
  <div className="flex items-center justify-end gap-3">
    {isUnsaved ? <span className="text-sm text-muted-foreground">Unsaved changes</span> : null}
    <PendingButton icon={Check} type="submit" pending={isPending}>
      {action}
    </PendingButton>
  </div>
);

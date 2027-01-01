import { Pencil, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Confirm } from "@/components/common/confirm";
import { RowMenu } from "@/components/common/row-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useInPlace } from "@/features/comments/api/mutations";

/** For whoever wrote something. `what` is such as a comment, and `note` is what else deleting does. */
export function OwnMenu({
  what,
  note = "",
  scope,
  remove,
  onDeleted,
  onEdit,
}: {
  what: string;
  note?: string;
  scope: string;
  remove: () => Promise<void>;
  onDeleted: () => void;
  onEdit: () => void;
}) {
  const [isDeleting, setIsDeleting] = useState(false);
  const isEditing = useRef(false);
  const removal = useInPlace(scope, remove);
  return (
    <>
      {/* The box takes the focus, so the menu must not give it back. */}
      <RowMenu name={`your ${what}`} finalFocus={() => !isEditing.current}>
        <DropdownMenuItem
          onClick={() => {
            isEditing.current = true;
            onEdit();
          }}
        >
          <Pencil />
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            setIsDeleting(true);
          }}
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </RowMenu>
      <Confirm
        isOpen={isDeleting}
        onOpenChange={setIsDeleting}
        icon={Trash2}
        title={`Delete this ${what}?`}
        body={`Its words are gone for good. ${note}`.trim()}
        action={`Delete ${what}`}
        mutation={removal}
        onDone={onDeleted}
      />
    </>
  );
}

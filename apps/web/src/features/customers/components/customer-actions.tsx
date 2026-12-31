import { Merge, MoreHorizontal, Trash2, UserX } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { CopyLink } from "@/components/common/copy-link";
import { IconButton } from "@/components/common/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { customerPath, customersPath } from "@/features/customers/model/address";
import { useShell } from "@/hooks/use-shell";
import { DeleteContact } from "./delete-contact.tsx";
import { MergeDialog } from "./merge-dialog.tsx";
import { TrashCustomer } from "./trash-customer.tsx";
import type { OpenCustomer } from "./trash-customer.tsx";

/** What can be done with an open company or contact. */
export function CustomerActions({ kind, customer }: OpenCustomer) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"merge" | "trash" | "delete" | null>(null);
  const leave = () => void navigate(customersPath(workspace.id, kind), { replace: true });
  const close = () => {
    setOpen(null);
  };
  return (
    <>
      <CopyLink path={customerPath(workspace.id, { kind, id: customer.id })} />
      <DropdownMenu>
        <DropdownMenuTrigger render={<IconButton label="More actions" />}>
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem
            onClick={() => {
              setOpen("merge");
            }}
          >
            <Merge />
            Merge with another {kind}
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              setOpen("trash");
            }}
          >
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
          {kind === "contact" ? (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                setOpen("delete");
              }}
            >
              <UserX />
              Delete now
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {open === "merge" ? <MergeDialog kind={kind} customer={customer} onClose={close} /> : null}
      <TrashCustomer
        kind={kind}
        customer={customer}
        isOpen={open === "trash"}
        onOpenChange={close}
        onDone={leave}
      />
      {kind === "contact" ? (
        <DeleteContact
          contact={customer}
          isOpen={open === "delete"}
          onOpenChange={close}
          onDone={leave}
        />
      ) : null}
    </>
  );
}

import { TRASH_DAYS } from "@company/shared";
import type { Company, Contact, CustomerKind } from "@company/shared";
import { Merge, MoreHorizontal, Trash2, UserX } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { CopyLink } from "@/components/common/copy-link";
import { IconButton } from "@/components/common/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTrashCustomer } from "@/features/customers/api/mutations";
import { customerPath, customersPath } from "@/features/customers/model/address";
import { countCustomers } from "@/features/customers/model/names";
import { useShell } from "@/hooks/use-shell";
import { DeleteContact } from "./delete-contact.tsx";
import { MergeDialog } from "./merge-dialog.tsx";

export interface Named {
  kind: CustomerKind;
  customer: Company | Contact;
}

export function CustomerActions({ kind, customer }: Named) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"merge" | "trash" | "delete" | null>(null);
  const { id, name } = customer;
  const along =
    "contacts" in customer
      ? { contact: customer.contacts.length, deal: customer.dealCount }
      : { contact: 0, deal: 0 };
  const count = along.contact + along.deal;
  const trash = useTrashCustomer(workspace.id, kind, id);
  const leave = () => void navigate(customersPath(workspace.id, kind), { replace: true });
  const stays =
    kind === "company"
      ? "Its projects and issues stay, without this customer until it is restored. "
      : "";
  return (
    <>
      <CopyLink path={customerPath(workspace.id, { kind, id })} />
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
      {open === "merge" ? (
        <MergeDialog
          kind={kind}
          customer={customer}
          onClose={() => {
            setOpen(null);
          }}
        />
      ) : null}
      <Confirm
        isOpen={open === "trash"}
        onOpenChange={() => {
          setOpen(null);
        }}
        icon={Trash2}
        title={`Move ${name} to Trash?`}
        body={`${count === 0 ? "" : `${countCustomers(along)} ${count === 1 ? "goes" : "go"} along. `}${stays}You can restore the ${kind} for ${TRASH_DAYS} days.`}
        action="Move to Trash"
        mutation={trash}
        onDone={() => {
          toast.success(`${name} is in Trash.`);
          leave();
        }}
      />
      {kind === "contact" ? (
        <DeleteContact
          contact={customer}
          isOpen={open === "delete"}
          onOpenChange={() => {
            setOpen(null);
          }}
          onDone={leave}
        />
      ) : null}
    </>
  );
}

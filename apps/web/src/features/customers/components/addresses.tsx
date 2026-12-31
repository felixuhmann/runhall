import { EMAIL_LIMIT, emailAddress } from "@company/shared";
import type { Contact } from "@company/shared";
import { Copy, Mail, Pencil, Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { RowMenu } from "@/components/common/row-menu";
import { TextDialog } from "@/components/common/text-dialog";
import { Outside } from "@/components/common/text-property";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useContactEdit } from "@/features/customers/hooks/use-customer-edit";

export function Addresses({ contact }: { contact: Contact }) {
  const { emails, doNotContact } = contact;
  const edit = useContactEdit(contact);
  /** The address that is being changed, or null for a new one. */
  const [open, setOpen] = useState<{ from: string | null } | null>(null);
  return (
    <section aria-label="Addresses" className="mt-6 grid content-start gap-1 text-sm">
      <h2 className="text-muted-foreground">Email addresses</h2>
      {emails.length > 0 ? (
        <ul>
          {emails.map((email) => (
            <li key={email} className="flex min-h-8 min-w-0 items-center gap-2">
              <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-1">
                {doNotContact ? (
                  <span title={email} className="truncate">
                    {email}
                  </span>
                ) : (
                  <Outside href={`mailto:${email}`}>{email}</Outside>
                )}
              </span>
              <RowMenu name={email}>
                <DropdownMenuItem
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(email)
                      .then(() => toast.success("Address copied."))
                  }
                >
                  <Copy />
                  Copy address
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    edit.forget();
                    setOpen({ from: email });
                  }}
                >
                  <Pencil />
                  Edit address
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    void edit.send({ property: "email", from: email, to: null });
                  }}
                >
                  <X />
                  Remove address
                </DropdownMenuItem>
              </RowMenu>
            </li>
          ))}
        </ul>
      ) : null}
      {emails.length < EMAIL_LIMIT ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2.5"
            onClick={() => {
              edit.forget();
              setOpen({ from: null });
            }}
          >
            <Plus aria-hidden data-icon="inline-start" />
            Add address
          </Button>
        </div>
      ) : null}
      {edit.refusal && !open ? (
        <p role="alert" className="wrap-anywhere text-destructive">
          {edit.refusal}
        </p>
      ) : null}
      {open ? (
        <TextDialog
          title={open.from === null ? "Add address" : "Edit address"}
          description="Only one contact in the workspace has it."
          label="Email address"
          start={open.from ?? ""}
          read={(text) => emailAddress.safeParse(text)}
          edit={edit}
          save={async (to) => {
            const answer = await edit.send({ property: "email", from: open.from, to });
            return answer.isSaved ? answer : { isSaved: false, now: null };
          }}
          onClose={() => {
            setOpen(null);
          }}
        />
      ) : null}
    </section>
  );
}

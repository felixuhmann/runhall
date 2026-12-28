import type { Company, ContactSummary } from "@company/shared";
import { Mail, Plus, Star, StarOff } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { PersonAvatar } from "@/components/names";
import { RowMenu } from "@/components/row-menu";
import { DoNotContactBadge } from "@/components/sales/customer-table";
import { NewContactDialog } from "@/components/sales/new-contact-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useCompanyEdit } from "@/hooks/use-customer-edit";
import { useShell } from "@/hooks/use-shell";
import { customerPath } from "@/lib/customers";

/** Who works there. */
export function CompanyContacts({ company }: { company: Company }) {
  const { contacts, mainContact } = company;
  const [isAdding, setIsAdding] = useState(false);
  const { send, refusal } = useCompanyEdit(company);
  return (
    <section aria-label="Contacts" className="mt-6 grid content-start gap-1 text-sm">
      <h2 className="text-muted-foreground">Contacts</h2>
      {contacts.length > 0 ? (
        <ul className="grid gap-1">
          {contacts.map((contact) => (
            <Row
              key={contact.id}
              contact={contact}
              isMain={contact.id === mainContact?.id}
              onMain={(to) => {
                void send({ property: "mainContact", from: mainContact?.id ?? null, to });
              }}
            />
          ))}
        </ul>
      ) : null}
      {refusal ? (
        <p role="alert" className="text-destructive wrap-anywhere">
          {refusal}
        </p>
      ) : null}
      <div>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5"
          onClick={() => {
            setIsAdding(true);
          }}
        >
          <Plus aria-hidden data-icon="inline-start" />
          Add contact
        </Button>
      </div>
      {isAdding ? (
        <NewContactDialog
          company={company}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </section>
  );
}

function Row({
  contact: { id, name, role, emails, doNotContact },
  isMain,
  onMain,
}: {
  contact: ContactSummary;
  isMain: boolean;
  onMain: (contactId: string | null) => void;
}) {
  const { workspace } = useShell();
  const [email] = emails;
  return (
    <li className="flex min-h-10 items-center gap-2">
      <PersonAvatar name={name} />
      <div className="grid min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <Link
            to={customerPath(workspace.id, { kind: "contact", id })}
            title={name}
            className="truncate rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {name}
          </Link>
          {isMain ? <Badge variant="secondary">Main</Badge> : null}
        </span>
        {role ? (
          <span title={role} className="truncate text-xs text-muted-foreground">
            {role}
          </span>
        ) : null}
        {doNotContact ? (
          <span>
            <DoNotContactBadge />
          </span>
        ) : null}
      </div>
      {email !== undefined && !doNotContact ? (
        <a
          href={`mailto:${email}`}
          aria-label={`Write to ${name}`}
          title={email}
          className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        >
          <Mail aria-hidden />
        </a>
      ) : null}
      <RowMenu name={name}>
        {isMain ? (
          <DropdownMenuItem
            onClick={() => {
              onMain(null);
            }}
          >
            <StarOff />
            Remove as main contact
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            onClick={() => {
              onMain(id);
            }}
          >
            <Star />
            Make main contact
          </DropdownMenuItem>
        )}
      </RowMenu>
    </li>
  );
}

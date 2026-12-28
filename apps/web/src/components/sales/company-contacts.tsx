import type { Company, ContactSummary, CustomerName } from "@company/shared";
import { Mail, Plus, Star, StarOff } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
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
import { companyQuery } from "@/lib/queries";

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
            <Row key={contact.id} contact={contact} isMain={contact.id === mainContact?.id}>
              <MainMenu
                contact={contact}
                isMain={contact.id === mainContact?.id}
                onMain={(to) => {
                  void send({ property: "mainContact", from: mainContact?.id ?? null, to });
                }}
              />
            </Row>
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

/** Whom to write to about work for a customer. */
export function MainContact({ company: { id, name } }: { company: CustomerName }) {
  const { workspace } = useShell();
  const { data } = useQuery(companyQuery(workspace.id, id));
  const main = data?.contacts.find((contact) => contact.id === data.mainContact?.id);
  return main ? (
    <section
      aria-label={`Contacts of ${name}`}
      className="mt-6 grid grid-cols-1 content-start gap-1 text-sm"
    >
      <h2 title={name} className="truncate text-muted-foreground">
        Contacts of {name}
      </h2>
      <ul>
        <Row contact={main} isMain />
      </ul>
    </section>
  ) : null;
}

function Row({
  contact: { id, name, role, emails, doNotContact },
  isMain,
  children,
}: {
  contact: ContactSummary;
  isMain: boolean;
  /** What can be done with the contact. */
  children?: ReactNode;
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
      {children}
    </li>
  );
}

const MainMenu = ({
  contact: { id, name },
  isMain,
  onMain,
}: {
  contact: ContactSummary;
  isMain: boolean;
  onMain: (contactId: string | null) => void;
}) => (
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
);

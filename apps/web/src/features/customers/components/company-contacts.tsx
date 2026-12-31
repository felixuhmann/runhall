import type { Company, CustomerName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { companyQuery } from "@/features/customers/api/queries";
import { useCompanyEdit } from "@/features/customers/hooks/use-customer-edit";
import { ContactMenu, ContactRow } from "@/features/customers/parts/contact-row";
import { NewContactDialog } from "@/features/customers/parts/new-contact-dialog";
import { useShell } from "@/hooks/use-shell";

export function CompanyContacts({ company }: { company: Company }) {
  const { contacts, mainContact } = company;
  const { send, refusal } = useCompanyEdit(company);
  return (
    <section aria-label="Contacts" className="mt-6 grid content-start gap-1 text-sm">
      <h2 className="text-muted-foreground">Contacts</h2>
      {contacts.length > 0 ? (
        <ul className="grid gap-1">
          {contacts.map((contact) => (
            <ContactRow key={contact.id} contact={contact} isMain={contact.id === mainContact?.id}>
              <ContactMenu
                contact={contact}
                isMain={contact.id === mainContact?.id}
                onMain={(to) => {
                  void send({ property: "mainContact", from: mainContact?.id ?? null, to });
                }}
              />
            </ContactRow>
          ))}
        </ul>
      ) : null}
      {refusal ? (
        <p role="alert" className="wrap-anywhere text-destructive">
          {refusal}
        </p>
      ) : null}
      <div>
        <AddContact company={company} isQuiet />
      </div>
    </section>
  );
}

export function AddContact({
  company,
  isQuiet = false,
}: {
  company: Company;
  /** Among other things, where it should not stand out. */
  isQuiet?: boolean;
}) {
  const [isAdding, setIsAdding] = useState(false);
  return (
    <>
      <Button
        variant={isQuiet ? "ghost" : "default"}
        size="sm"
        className={isQuiet ? "-ml-2.5" : ""}
        onClick={() => {
          setIsAdding(true);
        }}
      >
        <Plus aria-hidden data-icon="inline-start" />
        Add contact
      </Button>
      {isAdding ? (
        <NewContactDialog
          company={company}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </>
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
        <ContactRow contact={main} isMain />
      </ul>
    </section>
  ) : null;
}

import type { Company, CustomerName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { QuietButton } from "@/components/common/buttons";
import { SmallError } from "@/components/common/feedback";
import { SideSection } from "@/components/common/side-section";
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
    <SideSection label="Contacts">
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
      <SmallError>{refusal}</SmallError>
      <div>
        <AddContact company={company} isQuiet />
      </div>
    </SideSection>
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
  const add = () => {
    setIsAdding(true);
  };
  return (
    <>
      {isQuiet ? (
        <QuietButton onClick={add}>Add contact</QuietButton>
      ) : (
        <Button size="sm" onClick={add}>
          <Plus aria-hidden data-icon="inline-start" />
          Add contact
        </Button>
      )}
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
    <SideSection
      label={`Contacts of ${name}`}
      title={
        <span title={name} className="block truncate">
          Contacts of {name}
        </span>
      }
    >
      <ul>
        <ContactRow contact={main} isMain />
      </ul>
    </SideSection>
  ) : null;
}

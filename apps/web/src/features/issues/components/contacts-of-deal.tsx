import { useQuery } from "@tanstack/react-query";
import { SideSection } from "@/components/common/side-section";
import { ContactRow } from "@/features/customers/parts/contact-row";
import { dealQuery } from "@/features/deals/api/queries";
import { useShell } from "@/hooks/use-shell";

/** Whoever follows up has them at hand. */
export function ContactsOfDeal({ dealId }: { dealId: string }) {
  const { workspace } = useShell();
  const { data: { contacts, mainContact } = { contacts: [], mainContact: null } } = useQuery(
    dealQuery(workspace.id, dealId),
  );
  return contacts.length > 0 ? (
    <SideSection label="Contacts of the deal">
      <ul className="grid gap-1">
        {contacts.map((contact) => (
          <ContactRow key={contact.id} contact={contact} isMain={contact.id === mainContact?.id} />
        ))}
      </ul>
    </SideSection>
  ) : null;
}

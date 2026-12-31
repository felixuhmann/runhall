import { createCompanyInput, createContactInput } from "@company/shared";
import type { Company, Contact } from "@company/shared";
import { Title } from "@/components/common/title";
import { DoNotContactBadge } from "@/features/customers/components/customer-table";
import { useCompanyEdit, useContactEdit } from "@/features/customers/hooks/use-customer-edit";
import { savesText } from "@/hooks/use-edit";

export function CompanyTitle({ company }: { company: Company }) {
  const edit = useCompanyEdit(company);
  return (
    <Title
      name={company.name}
      line={company.about}
      lineName="description"
      edit={edit}
      nameDialog={{
        title: "Name of the company",
        description: "Everyone in the workspace sees it.",
        read: (text) => createCompanyInput.shape.name.safeParse(text),
        save: savesText(
          (to: string, from) => edit.send({ property: "name", from, to }),
          (now) => now.name,
        ),
      }}
      lineDialog={{
        title: "Description",
        description: "One line about what the company does. Lists and agents show it.",
        read: (text) => createCompanyInput.shape.about.safeParse(text.trim() || null),
        save: savesText(
          (to: string | null, seen) => edit.send({ property: "about", from: seen || null, to }),
          (now) => now.about,
        ),
      }}
    />
  );
}

export function ContactTitle({ contact }: { contact: Contact }) {
  const edit = useContactEdit(contact);
  return (
    <Title
      name={contact.name}
      line={contact.role}
      lineName="role"
      edit={edit}
      nameDialog={{
        title: "Name of the contact",
        description: "Everyone in the workspace sees it.",
        read: (text) => createContactInput.shape.name.safeParse(text),
        save: savesText(
          (to: string, from) => edit.send({ property: "name", from, to }),
          (now) => now.name,
        ),
      }}
      lineDialog={{
        title: "Role",
        description: "What they do there, such as Head of Product.",
        read: (text) => createContactInput.shape.role.safeParse(text.trim() || null),
        save: savesText(
          (to: string | null, seen) => edit.send({ property: "role", from: seen || null, to }),
          (now) => now.role,
        ),
      }}
    >
      {contact.doNotContact ? (
        <div>
          <DoNotContactBadge />
        </div>
      ) : null}
    </Title>
  );
}

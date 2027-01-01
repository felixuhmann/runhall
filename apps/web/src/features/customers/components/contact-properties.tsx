import { createContactInput } from "@company/shared";
import type { ChangeContactInput, Contact } from "@company/shared";
import { useId } from "react";
import type { ComponentProps } from "react";
import { SmallError } from "@/components/common/feedback";
import { PropertyRow } from "@/components/common/property-row";
import { Outside, TextProperty } from "@/components/common/text-property";
import { Switch } from "@/components/ui/switch";
import { useContactEdit } from "@/features/customers/hooks/use-customer-edit";
import { shortAddress, typedAddress } from "@/features/customers/model/company";
import { CompanyProperty } from "@/features/customers/parts/company-picker";
import { LastContactFact } from "@/features/customers/parts/last-contact";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import { rowOf } from "@/features/sales-fields/parts/fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { savesText } from "@/hooks/use-edit";

/** Each choice applies at once. */
export function ContactProperties({ contact }: { contact: Contact }) {
  const { fields } = useFields("contact");
  const phone = useContactEdit(contact);
  const link = useContactEdit(contact);
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <WorksAt contact={contact} />
      <ContactRow
        label="Owner"
        contact={contact}
        value={contact.owner?.userId ?? null}
        change={(from, to) => ({ property: "owner", from, to })}
      >
        {(props) => <OwnerPicker {...props} former={contact.owner} />}
      </ContactRow>
      <TextProperty
        label="Phone"
        description="With the code of the country, such as +49 40 1234567."
        value={contact.phone}
        shown={
          contact.doNotContact ? (
            <span className="min-w-0 truncate">{contact.phone}</span>
          ) : (
            <Outside href={`tel:${contact.phone?.replaceAll(/[^+\d]/gu, "") ?? ""}`}>
              {contact.phone ?? ""}
            </Outside>
          )
        }
        read={(text) => createContactInput.shape.phone.safeParse(text.trim() || null)}
        edit={phone}
        save={savesText(
          (to: string | null, seen) => phone.send({ property: "phone", from: seen || null, to }),
          (now) => now.phone,
        )}
      />
      <TextProperty
        label="Link"
        description="Such as their profile at LinkedIn."
        value={contact.link}
        shown={<Outside href={contact.link ?? ""}>{shortAddress(contact.link ?? "")}</Outside>}
        read={(text) => createContactInput.shape.link.safeParse(typedAddress(text))}
        edit={link}
        save={savesText(
          (to: string | null, seen) => link.send({ property: "link", from: seen || null, to }),
          (now) => now.link,
        )}
      />
      <LastContactFact last={contact.lastContact} />
      {fields.map((field) => (
        <ContactRow key={field.id} contact={contact} {...rowOf(field, contact.fields)} />
      ))}
      <DoNotContact contact={contact} />
    </section>
  );
}

function ContactRow<Value>({
  contact,
  ...row
}: Omit<ComponentProps<typeof PropertyRow<Value, ChangeContactInput>>, "edit"> & {
  contact: Contact;
}) {
  return <PropertyRow {...row} edit={useContactEdit(contact)} />;
}

const WorksAt = ({ contact }: { contact: Contact }) => (
  <CompanyProperty label="Company" company={contact.company}>
    {(picker) => (
      <ContactRow
        label="Company"
        contact={contact}
        value={contact.company?.id ?? null}
        change={(from, to) => ({ property: "company", from, to })}
      >
        {picker}
      </ContactRow>
    )}
  </CompanyProperty>
);

function DoNotContact({ contact }: { contact: Contact }) {
  const id = useId();
  const { send, isPending, refusal } = useContactEdit(contact);
  const { doNotContact } = contact;
  return (
    <div className="mt-2 grid gap-1 text-sm">
      <div className="flex min-h-8 items-center gap-2">
        <label htmlFor={id} className="flex-1 text-muted-foreground">
          Do not contact
        </label>
        <Switch
          id={id}
          checked={isPending ? !doNotContact : doNotContact}
          disabled={isPending}
          onCheckedChange={(to) => {
            void send({ property: "doNotContact", from: doNotContact, to });
          }}
        />
      </div>
      <SmallError>{refusal}</SmallError>
    </div>
  );
}

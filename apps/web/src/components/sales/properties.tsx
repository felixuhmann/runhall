import {
  createCompanyInput,
  createContactInput,
  domainOfWebsite,
  endpoints,
} from "@company/shared";
import type { ChangeCompanyInput, ChangeContactInput, Company, Contact } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { useId } from "react";
import type { ComponentProps } from "react";
import { LinkButton } from "@/components/buttons";
import { LabelPicker } from "@/components/issues/labels";
import { Fact, PropertyRow } from "@/components/property-row";
import { CompanyPicker, OwnerPicker, RelationshipPicker } from "@/components/sales/pickers";
import { Outside, TextProperty } from "@/components/sales/text-property";
import { Switch } from "@/components/ui/switch";
import { useCompanyEdit, useContactEdit } from "@/hooks/use-customer-edit";
import { savesText } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { customerPath, newCompany, shortAddress, typedAddress } from "@/lib/customers";
import { explain } from "@/lib/messages";
import { labelsQuery, useChange } from "@/lib/queries";

/** Each choice applies at once. */
export function CompanyProperties({ company }: { company: Company }) {
  const { workspace } = useShell();
  const { data: known = [] } = useQuery(labelsQuery(workspace.id));
  // One that somebody just made can come with the company before the list has it.
  const labels = [
    ...known,
    ...company.labels.filter(({ id }) => !known.some((label) => label.id === id)),
  ];
  const website = useCompanyEdit(company);
  const { domain } = company;
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <CompanyRow
        label="Relationship"
        company={company}
        value={company.relationship}
        change={(from, to) => ({ property: "relationship", from, to })}
      >
        {(props) => <RelationshipPicker {...props} />}
      </CompanyRow>
      <CompanyRow
        label="Owner"
        company={company}
        value={company.owner?.userId ?? null}
        change={(from, to) => ({ property: "owner", from, to })}
      >
        {(props) => <OwnerPicker {...props} former={company.owner} />}
      </CompanyRow>
      <TextProperty
        label="Website"
        description="Its domain is what Runhall recognizes the company by."
        value={company.website}
        shown={
          <Outside href={company.website ?? ""}>{shortAddress(company.website ?? "")}</Outside>
        }
        read={(text) => createCompanyInput.shape.website.safeParse(typedAddress(text))}
        edit={website}
        save={savesText(
          (to: string | null, seen) =>
            website.send({ property: "website", from: seen || null, to }),
          (now) => now.website,
        )}
      />
      {domain !== null &&
      (company.website === null || domainOfWebsite(company.website) !== domain) ? (
        <Fact label="Domain">
          <span title="From the address of a contact" className="min-w-0 truncate px-2.5 leading-7">
            {domain}
          </span>
        </Fact>
      ) : null}
      <CompanyRow
        label="Labels"
        company={company}
        value={company.labels.map(({ id }) => id)}
        change={(from, to) => {
          const added = to.find((id) => !from.includes(id));
          const removed = from.find((id) => !to.includes(id));
          return {
            property: "label",
            labelId: added ?? removed ?? "",
            isOn: added !== undefined,
          };
        }}
      >
        {(props) => <LabelPicker {...props} labels={labels} />}
      </CompanyRow>
    </section>
  );
}

function CompanyRow<Value>({
  company,
  ...row
}: Omit<ComponentProps<typeof PropertyRow<Value, ChangeCompanyInput>>, "edit"> & {
  company: Company;
}) {
  return <PropertyRow {...row} edit={useCompanyEdit(company)} />;
}

/** Each choice applies at once. */
export function ContactProperties({ contact }: { contact: Contact }) {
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

function WorksAt({ contact }: { contact: Contact }) {
  const { workspace } = useShell();
  const { company } = contact;
  const create = useChange(workspace.id, (name: string) =>
    call(endpoints.createCompany, { workspaceId: workspace.id }, newCompany({ name })),
  );
  return (
    <>
      <ContactRow
        label="Company"
        contact={contact}
        value={company?.id ?? null}
        change={(from, to) => ({ property: "company", from, to })}
      >
        {({ onChange, onOpen, isPlain }) => (
          <>
            <CompanyPicker
              isPlain={isPlain ?? false}
              current={company}
              onOpen={() => {
                create.reset();
                onOpen?.();
              }}
              onChoose={onChange}
              onCreate={(name, from) => {
                create.mutate(name, {
                  onSuccess: ({ id }) => {
                    onChange(id, from);
                  },
                });
              }}
            />
            {company ? (
              <LinkButton
                icon={ArrowUpRight}
                variant="ghost"
                size="icon-sm"
                title={`Open ${company.name}`}
                to={customerPath(workspace.id, { kind: "company", id: company.id })}
              >
                <span className="sr-only">Open {company.name}</span>
              </LinkButton>
            ) : null}
          </>
        )}
      </ContactRow>
      {create.error ? (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {explain(create.error)}
        </p>
      ) : null}
    </>
  );
}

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
      {refusal ? (
        <p role="alert" className="text-destructive wrap-anywhere">
          {refusal}
        </p>
      ) : null}
    </div>
  );
}

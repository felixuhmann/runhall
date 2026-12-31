import { createCompanyInput, domainOfWebsite } from "@company/shared";
import type { ChangeCompanyInput, Company } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { Fact, PropertyRow } from "@/components/common/property-row";
import { Outside, TextProperty } from "@/components/common/text-property";
import { useCompanyEdit } from "@/features/customers/hooks/use-customer-edit";
import { shortAddress, typedAddress } from "@/features/customers/model/company";
import { LastContactFact } from "@/features/customers/parts/last-contact";
import { RelationshipPicker } from "@/features/customers/parts/relationship-picker";
import { labelsQuery } from "@/features/labels/api/queries";
import { labelChange, labelsWith } from "@/features/labels/model/labels";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import { rowOf } from "@/features/sales-fields/parts/fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { savesText } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";

/** Each choice applies at once. */
export function CompanyProperties({ company }: { company: Company }) {
  const { workspace } = useShell();
  const { data: known = [] } = useQuery(labelsQuery(workspace.id));
  const labels = labelsWith(known, company.labels);
  const { fields } = useFields("company");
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
        change={labelChange}
      >
        {(props) => <LabelPicker {...props} labels={labels} />}
      </CompanyRow>
      <LastContactFact last={company.lastContact} />
      {fields.map((field) => (
        <CompanyRow key={field.id} company={company} {...rowOf(field, company.fields)} />
      ))}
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

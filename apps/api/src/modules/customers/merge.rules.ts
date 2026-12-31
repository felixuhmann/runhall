import {
  fieldTarget,
  formatNumber,
  importProperties,
  isToChoose,
  relationshipName,
} from "@company/shared";
import type { FieldValue, MergeProperty, SalesField } from "@company/shared";
import { sayDay } from "../sales-import/sales-import.text.ts";
import type { CompanyRow, ContactRow } from "./activity.schemas.ts";

const inWords = ({ type, choices }: SalesField, value: FieldValue | undefined) => {
  if (value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return formatNumber(value);
  }
  return type === "date" ? sayDay(value) : (choices.find(({ id }) => id === value)?.name ?? value);
};
function propertiesOf<Row extends CompanyRow | ContactRow>(
  { stays, other }: Record<"stays" | "other", Row>,
  own: Array<{ key: string; label: string; of: (row: Row) => string | null }>,
  fields: Array<SalesField>,
): Array<MergeProperty> {
  return [
    ...own.map(({ of, ...property }) => ({ ...property, stays: of(stays), other: of(other) })),
    ...fields.map((field) => ({
      key: fieldTarget(field.id),
      label: field.name,
      stays: inWords(field, stays.fields[field.id]),
      other: inWords(field, other.fields[field.id]),
    })),
  ].filter((property) => property.stays !== null || property.other !== null);
}

const { company, contact } = importProperties;
/** What two companies have, without what is empty for both. `fields` are those of companies. */
export const companyProperties = (
  two: Record<"stays" | "other", CompanyRow>,
  fields: Array<SalesField>,
) =>
  propertiesOf(
    two,
    [
      { key: "name", label: company.name, of: ({ name }) => name },
      { key: "website", label: company.website, of: ({ website }) => website },
      { key: "about", label: company.about, of: ({ about }) => about },
      {
        key: "relationship",
        label: company.relationship,
        of: ({ relationship }) => relationshipName[relationship],
      },
      { key: "owner", label: company.owner, of: ({ owner }) => owner?.name ?? null },
      {
        key: "mainContact",
        label: "Main contact",
        of: ({ mainContact }) => mainContact?.name ?? null,
      },
    ],
    fields,
  );
export const contactProperties = (
  two: Record<"stays" | "other", ContactRow>,
  fields: Array<SalesField>,
) =>
  propertiesOf(
    two,
    [
      { key: "name", label: contact.name, of: ({ name }) => name },
      { key: "role", label: contact.role, of: ({ role }) => role },
      { key: "company", label: contact.company, of: ({ company: at }) => at?.name ?? null },
      { key: "email", label: "First address", of: ({ emails }) => emails[0] ?? null },
      { key: "phone", label: contact.phone, of: ({ phone }) => phone },
      { key: "link", label: contact.link, of: ({ link }) => link },
      { key: "owner", label: contact.owner, of: ({ owner }) => owner?.name ?? null },
      // No is empty, so that it stays on when either of the two has it.
      {
        key: "doNotContact",
        label: contact.doNotContact,
        of: ({ doNotContact }) => (doNotContact ? "Yes" : null),
      },
    ],
    fields,
  );

/** Which values of the other one count, by key. Null when `take` names one that nobody can choose. */
export function takenKeys(
  properties: Array<MergeProperty>,
  take: Array<string>,
): ReadonlySet<string> | null {
  const open = new Set(properties.flatMap((it) => (isToChoose(it) ? [it.key] : [])));
  return take.every((key) => open.has(key))
    ? new Set([...take, ...properties.flatMap(({ key, stays }) => (stays === null ? [key] : []))])
    : null;
}

import { EMAIL_LIMIT } from "@company/shared";
import type {
  Currency,
  FieldValue,
  Label,
  Relationship,
  SalesField,
  SalesKind,
} from "@company/shared";

/** What an import can give one that has nothing there. All of them are empty without it. */
export interface Values {
  website?: string;
  domain?: string;
  about?: string;
  ownerId?: string;
  role?: string;
  companyId?: string;
  phone?: string;
  link?: string;
  doNotContact?: true;
  description?: string;
  once?: number;
  monthly?: number;
  closesOn?: string;
  source?: string;
  sentById?: string;
  mainContactId?: string;
}
export interface Additions {
  values: Values;
  emails: Set<string>;
  labelIds: Set<string>;
  contactIds: Set<string>;
  fields: Map<string, FieldValue>;
}

/** A company, contact or deal of the workspace. `has` are the values that are not empty. */
export interface KnownRow {
  id: string;
  name: string;
  isTrashed: boolean;
  has: Array<keyof Values>;
  companyId: string | null;
  emails: Array<string>;
  /** Also those of companies that were merged into it. */
  domains: Array<string>;
  labelIds: Array<string>;
  contactIds: Array<string>;
  fieldIds: Array<string>;
}

export interface ImportWorld {
  currency: Currency;
  members: Array<{ id: string; name: string; email: string }>;
  labels: Array<Label>;
  stages: Array<{ id: string; name: string }>;
  fields: Array<SalesField>;
  companies: Array<KnownRow>;
  contacts: Array<KnownRow>;
  deals: Array<KnownRow>;
}

/** One that the file is about, or a company that it names. */
export interface Subject {
  kind: SalesKind;
  id: string;
  isNew: boolean;
  isTrashed: boolean;
  name: string;
  companyId: string | null;
  has: Set<string>;
  emails: Set<string>;
  labelIds: Set<string>;
  contactIds: Set<string>;
  fieldIds: Set<string>;
  relationship: Relationship | null;
  stageId: string | null;
  adds: Additions;
}

export const keyOf = (name: string) => name.toLowerCase();
export const byName = <Row extends { name: string }>(rows: Array<Row>) => {
  const found = new Map<string, Row>();
  for (const row of rows) {
    if (!found.has(keyOf(row.name))) {
      found.set(keyOf(row.name), row);
    }
  }
  return (name: string) => found.get(keyOf(name));
};
/** The same for two of one name at one company. */
export const placeKey = (name: string, companyId: string | null) =>
  `${companyId ?? ""} ${keyOf(name)}`;

export const nothing = (): Additions => ({
  values: {},
  emails: new Set(),
  labelIds: new Set(),
  contactIds: new Set(),
  fields: new Map(),
});
export const subjectOf = (kind: SalesKind, row: KnownRow): Subject => ({
  kind,
  id: row.id,
  isNew: false,
  isTrashed: row.isTrashed,
  name: row.name,
  companyId: row.companyId,
  has: new Set(row.has),
  emails: new Set(row.emails),
  labelIds: new Set(row.labelIds),
  contactIds: new Set(row.contactIds),
  fieldIds: new Set(row.fieldIds),
  relationship: null,
  stageId: null,
  adds: nothing(),
});
/** One that only the file has so far. */
export const newSubject = (kind: SalesKind, id: string, name: string): Subject => ({
  ...subjectOf(kind, {
    id,
    name,
    isTrashed: false,
    has: [],
    companyId: null,
    emails: [],
    domains: [],
    labelIds: [],
    contactIds: [],
    fieldIds: [],
  }),
  isNew: true,
});
export const isFilled = ({ adds }: Subject) =>
  Object.keys(adds.values).length +
    adds.emails.size +
    adds.labelIds.size +
    adds.contactIds.size +
    adds.fields.size >
  0;

/** Gives it what it does not have, and overwrites nothing. */
export function fill(
  subject: Subject,
  adds: Partial<Additions>,
  isFree: (address: string) => boolean = () => true,
) {
  const given: Array<[string, unknown]> = Object.entries(adds.values ?? {});
  for (const [key, value] of given) {
    if (!subject.has.has(key)) {
      subject.has.add(key);
      Object.assign(subject.adds.values, { [key]: value });
    }
  }
  for (const address of adds.emails ?? []) {
    if (!subject.emails.has(address) && subject.emails.size < EMAIL_LIMIT && isFree(address)) {
      subject.emails.add(address);
      subject.adds.emails.add(address);
    }
  }
  for (const part of ["labelIds", "contactIds"] as const) {
    for (const id of adds[part] ?? []) {
      if (!subject[part].has(id)) {
        subject[part].add(id);
        subject.adds[part].add(id);
      }
    }
  }
  for (const [fieldId, value] of adds.fields ?? []) {
    if (!subject.fieldIds.has(fieldId)) {
      subject.fieldIds.add(fieldId);
      subject.adds.fields.set(fieldId, value);
    }
  }
}

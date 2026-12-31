import type { FieldValue, Relationship, SalesKind } from "@company/shared";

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

import { uuid } from "@company/shared";
import type { CustomerKind } from "@company/shared";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { CompanyRow, ContactRow } from "./activity.schemas.ts";
import { noCustomerCalled } from "./by-name.rules.ts";

interface Rows {
  company: CompanyRow;
  contact: ContactRow;
}
/** The company or the contact with this ID, also of one that was merged into it, or why there is none. */
export async function customerWith<Kind extends CustomerKind>(
  { companies, contacts }: WorkspaceRecords,
  kind: Kind,
  given: string,
): Promise<Rows[Kind] | string> {
  const own: { [Each in CustomerKind]: { now: (id: string) => Promise<Rows[Each] | undefined> } } =
    { company: companies, contact: contacts };
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await own[kind].now(id));
  return row && !row.trashedAt ? row : noCustomerCalled(given, kind);
}

import { issueKey, readIssueKey, uuid } from "@company/shared";
import type { WorkspaceRecords } from "../../database/records.ts";
import { noCustomerCalled } from "../customers/by-name.rules.ts";

/** The number in a key. Only an issue can be meant here, so a number is enough. */
export const issueNumberIn = (key: string, prefix: string) =>
  readIssueKey(/^\d+$/u.test(key.trim()) ? `#${key.trim()}` : key, prefix);

/** The issue with this key, or why there is none. */
export async function issueCalled(
  { issues, workspaces }: WorkspaceRecords,
  name: string,
  lock = false,
) {
  const prefix = await workspaces.prefix();
  const number = issueNumberIn(name, prefix);
  if (number === null) {
    return `“${name}” is not a key. Name the issue like ${issueKey(prefix, 12)}, or look with find_issues.`;
  }
  if (lock) {
    await issues.lock(number);
  }
  const row = await issues.find({ number });
  return row && !row.trashedAt
    ? { ...row, key: issueKey(prefix, number) }
    : `There is no issue ${issueKey(prefix, number)}. It may be in Trash.`;
}

/** The deal that a call names by its ID, or why it is not there. */
export async function dealCalled({ deals }: WorkspaceRecords, named: string | null | undefined) {
  if (named === null || named === undefined) {
    return null;
  }
  const { data: id } = uuid.safeParse(named.trim());
  return (id && (await deals.choice(id))) || noCustomerCalled(named, "deal");
}

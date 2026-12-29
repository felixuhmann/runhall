import type { Transaction } from "@company/db";

interface Pair {
  staysId: string;
  otherId: string;
  /** The own fields for which the value of the other one counts. */
  fieldIds: Array<string>;
}

/** What two companies or two contacts become when they are one, inside one transaction. */
export function salesMergeRecords(tx: Transaction, workspaceId: string) {
  return {
    /** What goes along with a company, without what is in Trash. */
    ofCompany: async (companyId: string) => {
      const live = { where: { workspaceId, companyId, trashedAt: null } };
      return {
        contacts: await tx.contact.count(live),
        deals: await tx.deal.count(live),
        projects: await tx.project.count(live),
        issues: await tx.issue.count(live),
        activity: await tx.salesActivity.count({
          where: { workspaceId, companyId, body: { not: null } },
        }),
      };
    },
    ofContact: async (contactId: string) => ({
      contacts: 0,
      deals: await tx.deal.count({
        where: { workspaceId, trashedAt: null, contacts: { some: { contactId } } },
      }),
      projects: 0,
      issues: 0,
      activity: await tx.salesActivityContact.count({ where: { workspaceId, contactId } }),
    }),

    /**
     * Gives everything of the other company to the one that stays, whose values are saved after this.
     * `domain` is the one that it no longer has, and still leads to it. Needs the workspace alone.
     */
    companies: async ({ staysId, otherId, fieldIds }: Pair, domain: string | null) => {
      await tx.$executeRaw`
        SELECT merge_companies(${staysId}::uuid, ${otherId}::uuid, ${fieldIds}::uuid[], ${domain})`;
    },
    /** `firstEmail` is the address to write to. */
    contacts: async ({ staysId, otherId, fieldIds }: Pair, firstEmail: string | null) => {
      await tx.$executeRaw`
        SELECT merge_contacts(${staysId}::uuid, ${otherId}::uuid, ${fieldIds}::uuid[], ${firstEmail})`;
    },
  };
}

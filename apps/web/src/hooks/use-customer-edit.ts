import { endpoints } from "@company/shared";
import type { ChangeCompanyInput, ChangeContactInput, Company, Contact } from "@company/shared";
import { useEdit } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { describeCompanyRefusal, describeContactRefusal } from "@/lib/customers";
import { companyQuery, contactQuery } from "@/lib/queries";

/** Changes one thing about the company on the screen. */
export function useCompanyEdit(company: Company) {
  const { workspace } = useShell();
  const params = { workspaceId: workspace.id, companyId: company.id };
  return useEdit<Company, ChangeCompanyInput>({
    shown: company,
    query: companyQuery(workspace.id, company.id),
    save: (input) => call(endpoints.changeCompany, params, input),
    describe: describeCompanyRefusal,
  });
}

/** Changes one thing about the contact on the screen. */
export function useContactEdit(contact: Contact) {
  const { workspace } = useShell();
  const params = { workspaceId: workspace.id, contactId: contact.id };
  return useEdit<Contact, ChangeContactInput>({
    shown: contact,
    query: contactQuery(workspace.id, contact.id),
    save: (input) => call(endpoints.changeContact, params, input),
    describe: describeContactRefusal,
  });
}

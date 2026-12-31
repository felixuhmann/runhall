import type { ChangeCompanyInput, ChangeContactInput, Company, Contact } from "@company/shared";
import { changeCompany, changeContact } from "@/features/customers/api/mutations";
import { companyQuery, contactQuery } from "@/features/customers/api/queries";
import {
  describeCompanyRefusal,
  describeContactRefusal,
} from "@/features/customers/model/customers";
import { useEdit } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";

export function useCompanyEdit(company: Company) {
  const { workspace } = useShell();
  return useEdit<Company, ChangeCompanyInput>({
    shown: company,
    query: companyQuery(workspace.id, company.id),
    save: (input) => changeCompany(workspace.id, company.id, input),
    describe: describeCompanyRefusal,
  });
}

export function useContactEdit(contact: Contact) {
  const { workspace } = useShell();
  return useEdit<Contact, ChangeContactInput>({
    shown: contact,
    query: contactQuery(workspace.id, contact.id),
    save: (input) => changeContact(workspace.id, contact.id, input),
    describe: describeContactRefusal,
  });
}

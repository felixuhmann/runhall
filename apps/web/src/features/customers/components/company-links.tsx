import type { Company } from "@company/shared";
import { changeCompany } from "@/features/customers/api/mutations";
import { useCompanyEdit } from "@/features/customers/hooks/use-customer-edit";
import { WorkLinks } from "@/features/pages/parts/work-links";
import { useShell } from "@/hooks/use-shell";

export function CompanyLinks({ company }: { company: Company }) {
  const { workspace } = useShell();
  return (
    <WorkLinks
      name={company.name}
      links={company.links}
      edit={useCompanyEdit(company)}
      titleEdit={useCompanyEdit(company)}
      unlink={(id) => changeCompany(workspace.id, company.id, { property: "unlink", id })}
    />
  );
}

import type { SalesField } from "@company/shared";
import { Users } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, useParams } from "react-router";
import { EmptyState } from "@/components/common/feedback";
import { ListBody } from "@/components/common/list-body";
import { ScreenTabs } from "@/components/common/screen-tabs";
import { Shown } from "@/components/common/shown";
import { companyQuery } from "@/features/customers/api/queries";
import { AddContact } from "@/features/customers/components/company-contacts";
import { ContactTable } from "@/features/customers/components/contact-table";
import { CustomerFrame } from "@/features/customers/components/customer-frame";
import { MissingCustomer } from "@/features/customers/components/missing-customer";
import { customerPath, trailTo } from "@/features/customers/model/address";
import { CompanyOverview } from "@/features/customers/screens/company/company-overview";
import { CompanyProjects } from "@/features/customers/screens/company/company-projects";
import type { InTab } from "@/features/customers/screens/company/company-tab";
import { CompanyDeals, NewCompanyDeal } from "@/features/deals/components/company-deals";
import { IssueView } from "@/features/issues/components/issue-view";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import { fieldsInTable } from "@/features/sales-fields/model/fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { useShell } from "@/hooks/use-shell";

type Tab = "overview" | "deals" | "projects" | "issues" | "contacts";
const tabs: Array<{ value: Tab; label: string }> = [
  { value: "overview", label: "Overview" },
  { value: "deals", label: "Deals" },
  { value: "projects", label: "Projects" },
  { value: "issues", label: "Issues" },
  { value: "contacts", label: "Contacts" },
];

export function CompanyScreen({ tab }: { tab: Tab }) {
  const { workspace } = useShell();
  const { companyId = "" } = useParams();
  // Asked for with the company, so that the table of contacts has its columns at once.
  const { fields } = useFields("contact");
  return (
    <Shown
      missing={<MissingCustomer kind="company" id={companyId} />}
      query={companyQuery(workspace.id, companyId)}
    >
      {(company) => {
        const path = customerPath(workspace.id, { kind: "company", id: company.id });
        if (company.id !== companyId) {
          // It became part of this one.
          return <Navigate to={tab === "overview" ? path : `${path}/${tab}`} replace />;
        }
        return (
          <OpenTab
            key={company.id}
            tab={tab}
            company={company}
            tabs={<ScreenTabs base={path} tab={tab} tabs={tabs} />}
            contactFields={fields}
          />
        );
      }}
    </Shown>
  );
}

function OpenTab({
  tab,
  contactFields,
  ...shown
}: InTab & { tab: Tab; contactFields: Array<SalesField> }) {
  const { company } = shown;
  switch (tab) {
    case "overview":
      return <CompanyOverview {...shown} />;
    case "deals":
      return (
        <InTable {...shown} add={<NewCompanyDeal company={company} />}>
          <CompanyDeals company={company} />
        </InTable>
      );
    case "projects":
      return <CompanyProjects {...shown} />;
    case "issues":
      return <CompanyIssues {...shown} />;
    case "contacts":
      return (
        <InTable {...shown} add={<AddContact company={company} />}>
          {company.contacts.length > 0 ? (
            <ContactTable rows={company.contacts} fields={fieldsInTable(contactFields, null)} />
          ) : (
            <EmptyState
              icon={Users}
              title="No contacts yet"
              body={`People who work at ${company.name} show up here.`}
            />
          )}
        </InTable>
      );
  }
}

const InTable = ({
  company,
  tabs: shown,
  add,
  children,
}: InTab & { add: ReactNode; children: ReactNode }) => (
  <CustomerFrame kind="company" customer={company} actions={add} tools={shown}>
    <ListBody>{children}</ListBody>
  </CustomerFrame>
);

function CompanyIssues({ company, tabs: shown }: InTab) {
  const { workspace } = useShell();
  return (
    <IssueView
      list={useIssueList()}
      frame={{ title: company.name, trail: trailTo(workspace.id, "company"), tabs: shown }}
    />
  );
}

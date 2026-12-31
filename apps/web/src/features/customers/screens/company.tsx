import { Users } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, useParams } from "react-router";
import { DetailLayout } from "@/components/common/detail-layout";
import { EmptyState } from "@/components/common/feedback";
import { ListBody } from "@/components/common/list-body";
import { Screen } from "@/components/common/screen";
import { ScreenTabs } from "@/components/common/screen-tabs";
import { Shown } from "@/components/common/shown";
import { companyQuery } from "@/features/customers/api/queries";
import { AddContact, CompanyContacts } from "@/features/customers/components/company-contacts";
import { CompanyLinks } from "@/features/customers/components/company-links";
import { CompanyProperties } from "@/features/customers/components/company-properties";
import { ContactTable } from "@/features/customers/components/contact-table";
import { CustomerFrame } from "@/features/customers/components/customer-frame";
import { MissingCustomer } from "@/features/customers/components/missing-customer";
import { CompanyTitle } from "@/features/customers/components/title";
import { customerPath, trailTo } from "@/features/customers/model/address";
import { CompanyProjects } from "@/features/customers/screens/company/company-projects";
import type { InTab } from "@/features/customers/screens/company/company-projects";
import { CompanyWork } from "@/features/customers/screens/company/company-work";
import { CompanyDeals, FewDeals, NewCompanyDeal } from "@/features/deals/components/company-deals";
import { IssueView } from "@/features/issues/components/issue-view";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import { CompanyActivity } from "@/features/sales-activity/components/activity";
import { fieldsInTable } from "@/features/sales-fields/model/fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { WorkThreads } from "@/features/threads/parts/work-threads";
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
        const shown = <ScreenTabs base={path} tab={tab} tabs={tabs} />;
        return tab === "issues" ? (
          <CompanyIssues key={company.id} company={company} tabs={shown} />
        ) : tab === "projects" ? (
          <CompanyProjects key={company.id} company={company} tabs={shown} />
        ) : tab === "deals" ? (
          <InTable
            key={company.id}
            company={company}
            tabs={shown}
            add={<NewCompanyDeal company={company} />}
          >
            <CompanyDeals company={company} />
          </InTable>
        ) : tab === "contacts" ? (
          <InTable
            key={company.id}
            company={company}
            tabs={shown}
            add={<AddContact company={company} />}
          >
            {company.contacts.length > 0 ? (
              <ContactTable rows={company.contacts} fields={fieldsInTable(fields, null)} />
            ) : (
              <EmptyState
                icon={Users}
                title="No contacts yet"
                body={`People who work at ${company.name} show up here.`}
              />
            )}
          </InTable>
        ) : (
          <CustomerFrame key={company.id} kind="company" customer={company} tools={shown}>
            <DetailLayout
              text={
                <>
                  <CompanyTitle company={company} />
                  <FewDeals company={company} />
                  <CompanyWork company={company} />
                </>
              }
              properties={
                <>
                  <CompanyProperties company={company} />
                  <CompanyContacts company={company} />
                  <CompanyLinks company={company} />
                  <WorkThreads threads={company.threads} />
                </>
              }
              activity={<CompanyActivity company={company} />}
            />
          </CustomerFrame>
        );
      }}
    </Shown>
  );
}

function InTable({
  company,
  tabs: shown,
  add,
  children,
}: InTab & { add: ReactNode; children: ReactNode }) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={company.name}
      trail={trailTo(workspace.id, "company")}
      actions={add}
      tools={shown}
    >
      <ListBody>{children}</ListBody>
    </Screen>
  );
}

function CompanyIssues({ company, tabs: shown }: InTab) {
  const { workspace } = useShell();
  return (
    <IssueView
      list={useIssueList()}
      frame={{ title: company.name, trail: trailTo(workspace.id, "company"), tabs: shown }}
    />
  );
}

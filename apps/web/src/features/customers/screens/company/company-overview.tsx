import { DetailLayout } from "@/components/common/detail-layout";
import { CompanyContacts } from "@/features/customers/components/company-contacts";
import { CompanyLinks } from "@/features/customers/components/company-links";
import { CompanyProperties } from "@/features/customers/components/company-properties";
import { CustomerFrame } from "@/features/customers/components/customer-frame";
import { CompanyTitle } from "@/features/customers/components/title";
import { FewDeals } from "@/features/deals/components/company-deals";
import { CompanyActivity } from "@/features/sales-activity/components/activity";
import { WorkThreads } from "@/features/threads/parts/work-threads";
import type { InTab } from "./company-tab.ts";
import { CompanyWork } from "./company-work.tsx";

export const CompanyOverview = ({ company, tabs }: InTab) => (
  <CustomerFrame kind="company" customer={company} tools={tabs}>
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

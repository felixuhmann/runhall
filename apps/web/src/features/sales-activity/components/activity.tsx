import type { Company, Contact, Deal } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChangeLine, LineIcon } from "@/features/comments/parts/activity";
import { companyQuery } from "@/features/customers/api/queries";
import { describeContactActivity } from "@/features/customers/model/wording";
import { dealQuery } from "@/features/deals/api/queries";
import { Logged } from "@/features/sales-activity/components/logged";
import { ofContact } from "@/features/sales-activity/parts/line-icons";
import { useShell } from "@/hooks/use-shell";
import { CompanyLineItem, DealLineItem, Where } from "./lines.tsx";
import { Lines, WrittenActivity } from "./written.tsx";

export function CompanyActivity({ company }: { company: Company }) {
  const { workspace } = useShell();
  const { dataUpdatedAt } = useQuery(companyQuery(workspace.id, company.id));
  return (
    <WrittenActivity
      about={{ kind: "company", id: company.id }}
      companyId={company.id}
      contacts={[]}
      followed={company}
      loadedAt={dataUpdatedAt}
      lines={company.activity}
    >
      {(line, writing) => <CompanyLineItem line={line} writing={writing} />}
    </WrittenActivity>
  );
}

export function DealActivity({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { dataUpdatedAt } = useQuery(dealQuery(workspace.id, deal.id));
  return (
    <WrittenActivity
      about={{ kind: "deal", id: deal.id }}
      companyId={deal.company.id}
      contacts={deal.mainContact ? [deal.mainContact] : []}
      followed={deal}
      loadedAt={dataUpdatedAt}
      lines={deal.activity}
    >
      {(line, writing) => <DealLineItem line={line} writing={writing} />}
    </WrittenActivity>
  );
}

/** Without a box, because what people write is about a company or a deal. */
export const ContactActivity = ({ contact }: { contact: Contact }) => (
  <section aria-label="Activity" className="grid content-start gap-4 border-t pt-6">
    <h2 className="font-semibold">Activity</h2>
    <Lines lines={contact.activity}>
      {(line) =>
        line.kind === "logged" ? (
          <Logged line={line} writing={null} where={<Where about={line.about} />} />
        ) : (
          <ChangeLine line={line} icon={<LineIcon icon={ofContact[line.kind]} />}>
            {describeContactActivity(line)}
          </ChangeLine>
        )
      }
    </Lines>
  </section>
);

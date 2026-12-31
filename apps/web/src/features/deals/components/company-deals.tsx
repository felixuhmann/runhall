import { dealStateName, dealsInOrder, formatValue, noDealFilter, NO_OWNER } from "@company/shared";
import type { Company, DealSummary } from "@company/shared";
import { Handshake, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Few, SHOWN } from "@/components/common/few";
import { Button } from "@/components/ui/button";
import { customerPath } from "@/features/customers/model/address";
import { DealTable } from "@/features/deals/components/deal-table";
import { NewDealDialog } from "@/features/deals/components/new-deal-dialog";
import { useDealEdits } from "@/features/deals/hooks/use-deal-edit";
import { useDeals } from "@/features/deals/hooks/use-deal-list";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import { ALL_STATES, dealPath } from "@/features/deals/model/address";
import { sumInWords } from "@/features/deals/model/amount";
import { StageIcon, StateIcon } from "@/features/deals/parts/icons";
import { lookerAt } from "@/features/people/model/looker";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { fieldsInTable } from "@/features/sales-fields/model/fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { useShell } from "@/hooks/use-shell";

/** The deals of a company, and the address of each with a list of only these around it. */
function useCompanyDeals({ id }: Company) {
  const { me, workspace } = useShell();
  const query = useDeals();
  const { data, dataUpdatedAt } = query;
  const { query: issuesQuery, followUps } = useFollowUps();
  return {
    query,
    issuesQuery,
    followUps,
    stages: data?.stages ?? [],
    deals: dealsInOrder(
      data?.deals ?? [],
      [{ ...noDealFilter, company: [id], state: ALL_STATES }],
      "closes",
      {
        ...lookerAt(me, workspace, dataUpdatedAt),
        followUps,
      },
    ),
    pathOf: (deal: Pick<DealSummary, "id">) =>
      dealPath(workspace.id, deal.id, { company: [id], state: ALL_STATES }),
  };
}

function AddDeal({ company, onClose }: { company: Company; onClose: () => void }) {
  const { me } = useShell();
  const { pathOf } = useCompanyDeals(company);
  return (
    <NewDealDialog
      start={{ stageId: null, companyId: company.id, ownerId: me.user.id }}
      pathOf={pathOf}
      onClose={onClose}
    />
  );
}

/** For the overview of a company. */
export function FewDeals({ company }: { company: Company }) {
  const { workspace } = useShell();
  const { query, stages, deals, pathOf } = useCompanyDeals(company);
  const [isAdding, setIsAdding] = useState(false);
  return (
    <>
      <Loaded query={query}>
        {() => (
          <Few
            title="Deals"
            count={deals.length}
            add="New deal"
            onAdd={() => {
              setIsAdding(true);
            }}
            all={`${customerPath(workspace.id, { kind: "company", id: company.id })}/deals`}
            nothing="No deal with this company yet."
          >
            {deals.slice(0, SHOWN).map((deal) => (
              <li key={deal.id} className="@container">
                <Link
                  to={pathOf(deal)}
                  title={deal.name}
                  className="flex min-h-10 items-center gap-3 py-1.5 pr-3 pl-4 outline-none hover:bg-muted/40 focus-visible:bg-muted"
                >
                  {deal.state === "open" ? (
                    <StageIcon stages={stages} id={deal.stage.id} />
                  ) : (
                    <StateIcon state={deal.state} />
                  )}
                  <span className="min-w-0 flex-1 @xl:flex @xl:items-center @xl:gap-3">
                    <span className="block truncate font-medium">{deal.name}</span>
                    <span className="flex shrink-0 grow flex-wrap gap-x-3 text-xs text-muted-foreground @xl:text-sm">
                      <span className="max-w-40 truncate">
                        {deal.state === "open" ? deal.stage.name : dealStateName[deal.state]}
                      </span>
                      <span className="tabular-nums @xl:ml-auto">
                        {formatValue(deal, workspace.currency)}
                      </span>
                    </span>
                  </span>
                  <span title={deal.owner?.name ?? NO_OWNER}>
                    <AssigneeIcon name={deal.owner?.name} />
                  </span>
                  <span className="sr-only">{deal.owner?.name ?? NO_OWNER}</span>
                </Link>
              </li>
            ))}
          </Few>
        )}
      </Loaded>
      {isAdding ? (
        <AddDeal
          company={company}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </>
  );
}

/** The tab with everything about them. */
export function CompanyDeals({ company }: { company: Company }) {
  const { currency } = useShell().workspace;
  const { query, issuesQuery, followUps, stages, deals, pathOf } = useCompanyDeals(company);
  const { fields } = useFields("deal");
  const open = deals.filter(({ state }) => state === "open");
  const edits = useDealEdits();
  return (
    <Loaded query={issuesQuery}>
      {() => (
        <Loaded query={query}>
          {() =>
            deals.length > 0 ? (
              <>
                {open.length > 0 ? (
                  <p className="px-2 pt-3 pb-1 text-sm text-muted-foreground tabular-nums">
                    Open: {sumInWords(open, currency)}
                  </p>
                ) : null}
                <DealTable
                  deals={deals}
                  stages={stages}
                  followUps={followUps}
                  fields={fieldsInTable(fields, null)}
                  pathOf={pathOf}
                  isOfCompany
                  {...edits}
                />
              </>
            ) : (
              <EmptyState
                icon={Handshake}
                title="No deals yet"
                body={`What you may sell to ${company.name} shows up here.`}
              />
            )
          }
        </Loaded>
      )}
    </Loaded>
  );
}

/** The button of that tab. */
export function NewCompanyDeal({ company }: { company: Company }) {
  const [isAdding, setIsAdding] = useState(false);
  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setIsAdding(true);
        }}
      >
        <Plus aria-hidden data-icon="inline-start" />
        New deal
      </Button>
      {isAdding ? (
        <AddDeal
          company={company}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </>
  );
}

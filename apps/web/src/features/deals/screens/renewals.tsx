import { dealsInOrder, noDealFilter, renewalWhen, toRenew } from "@company/shared";
import type { DealFilter } from "@company/shared";
import { Layers, ListFilter, Repeat, X } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { FilterChips, FilterChoices, ActiveFilters, FilterMenu } from "@/components/common/filters";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { customerViewName, salesPath } from "@/features/customers/model/address";
import { customerField, useOwnerField } from "@/features/customers/parts/filter-fields";
import { RenewalPart } from "@/features/deals/components/renewal-part";
import { useRenewal } from "@/features/deals/hooks/use-closing";
import { useDealAddress } from "@/features/deals/hooks/use-deal-address";
import { useDeals } from "@/features/deals/hooks/use-deal-list";
import { dealsPath } from "@/features/deals/model/address";
import { useShell, useToday } from "@/hooks/use-shell";

type Field = "owner" | "company";
const none = { owner: [], company: [] };

/** Deals that bring something each month and end. They stand here until someone renews them. */
export function RenewalsScreen() {
  const { me, workspace } = useShell();
  const today = useToday();
  const query = useDeals();
  const { address, change } = useDealAddress();
  const { owner, company } = address;
  const isFiltered = owner.length + company.length > 0;
  const renewing = useRenewal();
  const all = query.data?.deals ?? [];
  const fields = [useOwnerField(all), customerField(all)];
  const set = (field: Field, values: Array<string>) => {
    change({ [field]: values } satisfies Partial<Record<Field, Array<string>>>);
  };
  const filter: DealFilter = { ...noDealFilter, state: ["won"], owner, company };
  const shown = dealsInOrder(all, [filter], "closes", {
    me: me.user.id,
    today,
    followUps: new Map(),
  });
  const parts = renewalWhen.options.map((when) => ({ when, deals: toRenew(shown, when, today) }));
  return (
    <Screen
      isFilled
      title="Renewals"
      trail={[
        { label: "Sales", to: salesPath(workspace.id) },
        { label: customerViewName.deal.all, to: dealsPath(workspace.id) },
      ]}
      actions={
        <FilterMenu align="end">
          <FilterChoices fields={fields} values={address} onChange={set} />
        </FilterMenu>
      }
      tools={
        isFiltered ? (
          <ActiveFilters
            className="px-4 pb-3"
            onClear={() => {
              change(none);
            }}
          >
            <FilterChips fields={fields} values={address} onChange={set} />
          </ActiveFilters>
        ) : null
      }
    >
      <Loaded query={query}>
        {() =>
          parts.some(({ deals }) => deals.length > 0) ? (
            <div className="grid h-full content-start gap-8 overflow-y-auto border-t px-4 pt-4 pb-16">
              {parts.map(({ when, deals }) =>
                deals.length > 0 ? (
                  <RenewalPart key={when} when={when} deals={deals} renewing={renewing} />
                ) : null,
              )}
            </div>
          ) : isFiltered ? (
            <EmptyState
              icon={ListFilter}
              title="No renewals match these filters"
              body="Other renewals are hidden by them."
            >
              <Button
                variant="outline"
                onClick={() => {
                  change(none);
                }}
              >
                <X aria-hidden data-icon="inline-start" />
                Clear filters
              </Button>
            </EmptyState>
          ) : (
            <EmptyState
              icon={Repeat}
              title="Nothing to renew"
              body="Won deals with a monthly value and an end show up here."
            >
              <LinkButton
                icon={Layers}
                variant="outline"
                to={dealsPath(workspace.id, { state: ["won"] })}
              >
                Won deals
              </LinkButton>
            </EmptyState>
          )
        }
      </Loaded>
    </Screen>
  );
}

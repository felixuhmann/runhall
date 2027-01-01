import { Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { useDeals } from "@/features/deals/hooks/use-deal-list";
import { CurrencySettings } from "@/features/sales-fields/components/currency-settings";
import { Fields } from "@/features/sales-fields/components/field-settings";
import { StageSettings } from "@/features/sales-fields/components/stage-settings";

export function SalesSettings() {
  return (
    <Screen title="Sales">
      <Loaded query={useDeals()}>
        {(list) => (
          <>
            <Fields />
            <StageSettings list={list} />
            <CurrencySettings />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

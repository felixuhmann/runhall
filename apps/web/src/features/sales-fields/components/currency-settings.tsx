import { currency } from "@company/shared";
import type { Currency } from "@company/shared";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useChangeSettings } from "@/features/sales-fields/api/mutations";
import {
  describeRefusal,
  useIsSalesEditor,
} from "@/features/sales-fields/hooks/use-sales-settings";
import { useShell } from "@/hooks/use-shell";

const currencyNames = new Intl.DisplayNames("en", { type: "currency" });
const symbolOf = (code: Currency) =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency: code,
    currencyDisplay: "narrowSymbol",
  })
    .formatToParts(0)
    .find(({ type }) => type === "currency")?.value ?? code;
const currencies = currency.options.map((value) => ({
  value,
  label: `${currencyNames.of(value) ?? value} (${symbolOf(value)})`,
}));

export function CurrencySettings() {
  const { workspace } = useShell();
  const isEditor = useIsSalesEditor();
  const { mutate, isPending, error, variables } = useChangeSettings(workspace.id);
  const value = isPending && variables.change === "currency" ? variables.to : workspace.currency;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Currency</CardTitle>
        <CardDescription>
          All values of deals use it. Changing it converts nothing.
          {isEditor ? null : " Only the owner and admins can change it."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3">
          <FormField label="Currency">
            {(control) => (
              <Select
                items={currencies}
                value={value}
                disabled={!isEditor || isPending}
                onValueChange={(next) => {
                  const { data: to } = currency.safeParse(next);
                  if (to && to !== workspace.currency) {
                    mutate({ change: "currency", from: workspace.currency, to });
                  }
                }}
              >
                <SelectTrigger {...control} className="w-full sm:w-72">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencies.map((each) => (
                    <SelectItem key={each.value} value={each.value}>
                      {each.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          {error ? <ErrorText>{describeRefusal(error)}</ErrorText> : null}
        </div>
      </CardContent>
    </Card>
  );
}

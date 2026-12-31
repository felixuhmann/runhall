import { createDealInput, formatMoney } from "@company/shared";
import { Coins } from "lucide-react";
import type { PickerProps } from "@/components/common/picker";
import { TypedPicker } from "@/components/common/typed-picker";
import { NO_AMOUNT, readAmount, writeAmount } from "@/features/deals/model/amount";
import { useShell } from "@/hooks/use-shell";

const amount = createDealInput.shape.once;
/** Asks for an amount in the currency of the workspace. `label` is what it is for, such as Once. */
export function AmountPicker(props: PickerProps<number | null> & { label: string }) {
  const { currency } = useShell().workspace;
  return (
    <TypedPicker
      {...props}
      question={`${props.label} in ${currency}`}
      icon={<Coins aria-hidden />}
      action="Set amount"
      show={(value) => formatMoney(value, currency)}
      start={writeAmount}
      read={(text) => {
        const typed = readAmount(text);
        const { data, error } = amount.safeParse(typed);
        return error
          ? { problem: typed === undefined ? NO_AMOUNT : error.issues[0]?.message }
          : { value: data };
      }}
      input={{ inputMode: "decimal" }}
    />
  );
}

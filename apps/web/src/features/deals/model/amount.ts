import { NO_VALUE, formatMoney, sumOfDeals } from "@company/shared";
import type { Currency, DealSummary } from "@company/shared";

export const NO_AMOUNT = "Enter an amount such as 1800 or 1800.50.";
const amountText = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+)(?:[.,]\d{1,2})?$/u;
/** Hundredths from “1800”, “1.800” or “€1,800.50”. Null for nothing, and undefined for no amount. */
export function readAmount(text: string): number | null | undefined {
  const plain = text.replaceAll(/[\s'’\p{Sc}]/gu, "");
  if (plain === "") {
    return null;
  }
  if (!amountText.test(plain)) {
    return undefined;
  }
  const cents = /[.,](\d{1,2})$/u.exec(plain)?.[1] ?? "";
  const whole = cents ? plain.slice(0, -cents.length) : plain;
  return Number(whole.replaceAll(/\D/gu, "")) * 100 + Number(cents.padEnd(2, "0"));
}
/** As someone would type it. */
export const writeAmount = (hundredths: number | null) =>
  hundredths === null ? "" : (hundredths / 100).toFixed(hundredths % 100 === 0 ? 0 : 2);

/** Such as “€128,500 once and €6,150 a month in 9 deals”. */
export function sumInWords(deals: Array<DealSummary>, currency: Currency): string {
  const { once, monthly } = sumOfDeals(deals);
  const parts = [
    ...(once > 0 ? [`${formatMoney(once, currency)} once`] : []),
    ...(monthly > 0 ? [`${formatMoney(monthly, currency)} a month`] : []),
  ];
  return `${parts.join(" and ") || NO_VALUE} in ${countDeals(deals.length)}`;
}
export const countDeals = (count: number) => (count === 1 ? "1 deal" : `${count} deals`);

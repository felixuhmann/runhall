import { z } from "zod";
import type { Currency } from "../primitives.ts";

/** In hundredths of the currency. Nothing is null and never 0. */
export const amount = z
  .int()
  .min(1, "Enter an amount above 0, or none.")
  .max(100_000_000_000, "Enter a billion or less.")
  .nullable();

export const NO_VALUE = "No value yet";
/** Such as €1,800, or €1,800.50 when it is not whole. */
export const formatMoney = (hundredths: number, of: Currency): string =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency: of,
    trailingZeroDisplay: "stripIfInteger",
  }).format(hundredths / 100);
/** Such as €24,000 + €1,800 a month. */
export const formatValue = (
  { once, monthly }: { once: number | null; monthly: number | null },
  of: Currency,
): string =>
  [once ? formatMoney(once, of) : null, monthly ? `${formatMoney(monthly, of)} a month` : null]
    .filter((part) => part !== null)
    .join(" + ") || NO_VALUE;

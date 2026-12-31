import { formatValue } from "@company/shared";
import type { Currency } from "@company/shared";

export const toHundredths = (value: number) => Math.round(value * 100);
const inHundredths = (value: number | null) => (value === null ? null : toHundredths(value));
export const valueOf = (value: { once: number | null; monthly: number | null }, of: Currency) =>
  formatValue({ once: inHundredths(value.once), monthly: inHundredths(value.monthly) }, of);

export const NO_CENTS = "Amounts have at most two decimals.";
export const isAmount = (value: number | null | undefined) =>
  !value || Math.abs(value * 100 - toHundredths(value)) < 1e-4;
export const hundredths = (value: number | null) => (value === null ? null : toHundredths(value));

import type { Budget } from "@company/shared";

const sizes = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"].map(
  (unit) =>
    new Intl.NumberFormat("en", {
      style: "unit",
      unit,
      // Only this one gets a plural: 5 bytes, 1.2 MB.
      unitDisplay: unit === "byte" ? "long" : "short",
      maximumFractionDigits: 1,
    }),
);
/** Such as 1.2 MB, with 1,000 bytes in a kilobyte like the file managers of most computers. */
export function formatSize(bytes: number): string {
  const step = Math.min(sizes.length - 1, Math.floor(Math.log10(Math.max(1, bytes)) / 3));
  return sizes[step]?.format(bytes / 1000 ** step) ?? "";
}

const dollars = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 6,
});

export const formatAmount = (unit: Budget["unit"], amount: number) =>
  unit === "usd" ? dollars.format(amount) : `${amount.toLocaleString("en")} tokens`;

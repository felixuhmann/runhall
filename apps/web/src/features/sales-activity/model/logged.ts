import type { CustomerName } from "@company/shared";

/** When it took place, and who took part. */
export interface Details {
  day: string;
  contacts: Array<CustomerName>;
}
export const checkDay = ({ day }: Details, today: string) =>
  day === ""
    ? "Enter the day on which it took place."
    : day > today
      ? "This day is still to come. Log it once it took place."
      : null;

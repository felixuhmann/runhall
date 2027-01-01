import type { CustomerName } from "@company/shared";

/** When it took place, and who took part. */
export interface Details {
  day: string;
  contacts: Array<CustomerName>;
}
/** What is wrong with the day, if anything is. */
export function checkDay({ day }: Details, today: string): string | null {
  if (day === "") {
    return "Enter the day on which it took place.";
  }
  return day > today ? "This day is still to come. Log it once it took place." : null;
}

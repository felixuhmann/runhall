import type { Budget, Spending, SpendingInput, Usage, UsedBudget } from "@company/shared";
import { createParser } from "nuqs";
import { formatAmount } from "@/lib/format/numbers";

export type Whose = SpendingInput["whose"];

/** In an address and as the value of a choice: `everyone`, `person.<id>` or `role.<id>`. */
export const writeWhose = (whose: Whose): string =>
  whose.kind === "everyone" ? whose.kind : `${whose.kind}.${whose.id}`;

export function readWhose(value: string): Whose | null {
  const [kind, id] = value.split(".", 2);
  if (kind === "person" || kind === "role") {
    return id ? { kind, id } : null;
  }
  return kind === "everyone" ? { kind } : null;
}

export const parseAsWhose = createParser({ parse: readWhose, serialize: writeWhose });

/** The people whose use is on screen. */
export function peopleOf({ people, roles }: Pick<Spending, "people" | "roles">, whose: Whose) {
  switch (whose.kind) {
    case "everyone":
      return people;
    case "person":
      return people.filter(({ id }) => id === whose.id);
    case "role": {
      const role = roles.find(({ id }) => id === whose.id);
      return people.filter(({ id }) => role?.memberIds.includes(id));
    }
  }
}

const inUtc = (style: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en", { ...style, timeZone: "UTC" });
const longMonth = inUtc({ month: "long", year: "numeric" });
const shortMonth = inUtc({ month: "short" });

/** Such as December 2026. */
export const formatMonth = (month: string) => longMonth.format(new Date(month));
/** Such as Dec. */
export const formatShortMonth = (month: string) => shortMonth.format(new Date(month));

const cents = new Intl.NumberFormat("en", { style: "currency", currency: "USD" });
/** For less than a cent. */
const fractions = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumSignificantDigits: 2,
});
const count = new Intl.NumberFormat("en");
export const formatTokens = (tokens: number) => count.format(tokens);

/** Rounded to cents, because the digits after them say nothing about a sum. */
export const formatSum = (unit: Budget["unit"], amount: number) =>
  unit === "tokens"
    ? `${formatTokens(amount)} tokens`
    : (amount > 0 && amount < 0.01 ? fractions : cents).format(amount);

const short = { notation: "compact", maximumSignificantDigits: 3 } as const;
const shortDollars = new Intl.NumberFormat("en", { ...short, style: "currency", currency: "USD" });
const shortCount = new Intl.NumberFormat("en", short);
/** With all cents, so $0.30 and not $0.3. */
const fewDollars = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 6,
  trailingZeroDisplay: "stripIfInteger",
});
/** Such as $0.30, $1.2K or 3M, for the side of a chart. */
export function formatAxis(unit: Budget["unit"], amount: number): string {
  const dollars = amount < 100 ? fewDollars : shortDollars;
  return (unit === "tokens" ? shortCount : dollars).format(amount);
}

/** Null when nothing says what it cost, which is not the same as $0. */
export const costOf = ({ cost, tokensWithoutPrice }: Usage): string | null =>
  cost === 0 && tokensWithoutPrice > 0 ? null : formatSum("usd", cost);

/** Null when every cost is known. */
export const withoutPrice = ({ tokensWithoutPrice }: Usage): string | null =>
  tokensWithoutPrice > 0 ? `${formatSum("tokens", tokensWithoutPrice)} without a price` : null;

/** The limit stands as someone entered it, and what is left of it like every other sum. */
export const leftOf = ({ budget: { unit, amount }, used }: UsedBudget) =>
  `${formatSum(unit, Math.max(0, amount - used[unit]))} of ${formatAmount(unit, amount)}`;

export const isUsedUp = ({ budget: { unit, amount }, used }: UsedBudget) => used[unit] >= amount;

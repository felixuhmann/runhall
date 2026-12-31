import type { Deal, Winning } from "@company/shared";
import { writeAmount } from "./amount.ts";

/** Whether an earlier try, whose answer got lost, already won it as it is asked for now. */
export const isWonAsSent = (made: Deal, sent: Winning) =>
  made.closedOn === sent.on &&
  made.once === sent.once &&
  made.monthly === sent.monthly &&
  made.startsOn === sent.startsOn &&
  made.endsOn === sent.endsOn &&
  (made.project?.id ?? null) === (sent.project.kind === "none" ? null : sent.project.id) &&
  (sent.project.kind !== "new" || made.project?.name === sent.project.name);

/** What the dialog shows of a deal before someone types. */
export const wonTextOf = ({ once, monthly, startsOn, endsOn }: Winning["saw"], today: string) => ({
  once: writeAmount(once),
  monthly: writeAmount(monthly),
  startsOn: startsOn ?? today,
  endsOn: endsOn ?? "",
});

export type WonProblems = Partial<
  Record<"on" | "once" | "monthly" | "endsOn" | "name" | "form", string>
>;
export const wonFieldOf = (path: Array<PropertyKey>): keyof WonProblems => {
  const [first, second] = path;
  return first === "on" || first === "once" || first === "monthly" || first === "endsOn"
    ? first
    : second === "name"
      ? "name"
      : "form";
};

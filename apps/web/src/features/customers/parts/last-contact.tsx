import type { LastContact } from "@company/shared";
import { Fact } from "@/components/common/property-row";
import { useToday } from "@/hooks/use-shell";
import { describeLastContact } from "@/features/customers/model/customers";
import { formatDay } from "@/features/issues/model/issues";

/** It follows from what people log, so nobody sets it. */
export function LastContactFact({ last }: { last: LastContact | null }) {
  const today = useToday();
  return (
    <Fact label="Last contact">
      <span
        title={last ? formatDay(last.day, true) : undefined}
        className={`min-w-0 px-2.5 leading-7 ${last ? "" : "text-muted-foreground"}`}
      >
        {describeLastContact(last, today)}
      </span>
    </Fact>
  );
}

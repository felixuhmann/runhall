import { Card, CardContent } from "@/components/ui/card";
import type { countsOf } from "@/features/sales-import/model/sales-import";
import { inFull } from "@/features/sales-import/model/sales-import";

export const ImportCounts = ({
  counts,
  isOld = false,
}: {
  counts: ReturnType<typeof countsOf>;
  /** While the numbers for another choice are on their way. */
  isOld?: boolean;
}) => (
  <ul aria-label="Rows" aria-busy={isOld} className="grid gap-3 sm:grid-cols-3">
    {counts.map(({ count, label, note }) => (
      <li key={label} className={isOld ? "opacity-50" : ""}>
        <Card size="sm" className="h-full">
          <CardContent>
            <p className="text-2xl font-semibold tabular-nums">{inFull(count)}</p>
            <p>{label}</p>
            {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
          </CardContent>
        </Card>
      </li>
    ))}
  </ul>
);

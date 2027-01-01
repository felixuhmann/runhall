import { leftOutText } from "@company/shared";
import type { ImportPreview, SalesKind } from "@company/shared";
import { inFull } from "@/features/sales-import/model/sales-import";

export const LeftOut = ({
  preview: { leftOut },
  kind,
}: {
  preview: ImportPreview;
  kind: SalesKind;
}) =>
  leftOut.length === 0 ? null : (
    <section aria-label="Left out" className="grid gap-1 text-sm">
      <h3 className="font-medium">Left out</h3>
      {leftOut.map(({ reason, count, rows }) => (
        <p key={reason} className="wrap-anywhere text-muted-foreground">
          {leftOutText(reason, kind)}: row {rows.join(", ")}
          {count > rows.length ? ` and ${inFull(count - rows.length)} more` : ""}
        </p>
      ))}
    </section>
  );

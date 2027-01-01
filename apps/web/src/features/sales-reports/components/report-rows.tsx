import { useId } from "react";
import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Nothing, ReportLink } from "./report-links.tsx";

interface Value {
  text: string;
  /** Null for no deals. */
  to: string | null;
}
interface Row {
  key: string;
  name: string;
  size: number;
  value: Value;
  /** Everything that the value is a part of. */
  of?: Value;
}

/** A bar for each row. Its value stands beside it, so the bar itself says nothing more. */
export function ReportRows({
  title,
  note,
  nothing,
  rows,
}: {
  title: string;
  note: ReactNode;
  nothing: string;
  rows: Array<Row>;
}) {
  const id = useId();
  const longest = Math.max(1, ...rows.map(({ size }) => size));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 id={id}>{title}</h2>
        </CardTitle>
        <CardDescription>
          <span className="tabular-nums">{note}</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <Nothing>{nothing}</Nothing>
        ) : (
          <ul aria-labelledby={id} className="grid gap-4 text-sm">
            {rows.map(({ key, name, size, value, of }) => (
              <li key={key} className="grid gap-1.5">
                <div className="flex justify-between gap-4">
                  <span className="min-w-0 wrap-anywhere">{name}</span>
                  <span className="text-right text-muted-foreground tabular-nums">
                    <ValueLink {...value} label={of ? `${name}: ${value.text} won` : null} />
                    {of ? (
                      <>
                        {" of "}
                        <ValueLink {...of} label={`${name}: ${of.text} won or lost`} />
                      </>
                    ) : null}
                  </span>
                </div>
                <span
                  aria-hidden
                  className="h-2.5 min-w-px rounded-r-sm bg-chart-2"
                  style={{ width: `${(100 * size) / longest}%` }}
                />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const ValueLink = ({ text, to, label }: Value & { label: string | null }) =>
  to === null ? (
    text
  ) : (
    <ReportLink to={to}>
      {label ? (
        <>
          <span aria-hidden>{text}</span>
          <span className="sr-only">{label}</span>
        </>
      ) : (
        text
      )}
    </ReportLink>
  );

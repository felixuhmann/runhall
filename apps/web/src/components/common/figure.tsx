import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function Figure({
  label,
  note,
  children,
}: {
  label: string;
  note?: ReactNode;
  children: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle>
          <span className="text-2xl wrap-anywhere tabular-nums">{children}</span>
        </CardTitle>
      </CardHeader>
      {note ? (
        <CardContent>
          <p className="text-muted-foreground tabular-nums">{note}</p>
        </CardContent>
      ) : null}
    </Card>
  );
}

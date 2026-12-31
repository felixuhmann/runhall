import { useId } from "react";
import type { ReactNode } from "react";
import { Table } from "@/components/ui/table";

export function TableSection({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid grid-cols-1 gap-2">
      <h2 id={id} className="font-medium">
        {title}
      </h2>
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      <Table aria-labelledby={id}>{children}</Table>
    </section>
  );
}

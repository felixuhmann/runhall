import type { ImportPreview, SalesField, SalesKind } from "@company/shared";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { goalsOf, inFull } from "@/features/sales-import/model/sales-import";
import { useShell } from "@/hooks/use-shell";
import { GoalSelect } from "./goal-select.tsx";

export function ImportColumns({
  preview: { columns, ignored },
  kind,
  fields,
  onChange,
}: {
  preview: ImportPreview;
  kind: SalesKind;
  fields: Array<SalesField>;
  onChange: (columns: Array<string | null>) => void;
}) {
  const { workspace } = useShell();
  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className="sm:w-1/4">Column in your file</TableHead>
          <TableHead className="hidden sm:table-cell">For example</TableHead>
          <TableHead className="w-1/2 sm:w-2/5">Goes to</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {columns.map((column, index) => {
          const { name, example, readAs, to } = column;
          const unused = ignored.find((it) => it.column === name);
          const goals = goalsOf(column, kind, fields, workspace.role);
          return (
            // Two columns can have the same name.
            <TableRow key={index}>
              <TableCell className="wrap-anywhere whitespace-normal">
                {name}
                <span className="block text-xs text-muted-foreground sm:hidden">
                  {example}
                  {readAs ? `, read as ${readAs}` : ""}
                </span>
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <div className="text-muted-foreground">
                  <p title={example ?? undefined} className="truncate">
                    {example ?? "Empty"}
                  </p>
                  {readAs ? <p className="text-xs">Read as {readAs}</p> : null}
                </div>
              </TableCell>
              <TableCell className="whitespace-normal">
                <GoalSelect
                  label={`${name} goes to`}
                  value={to}
                  none="Leave out"
                  groups={[
                    { name: "New field", goals: goals.newFields },
                    { name: "Your fields", goals: goals.fields },
                    { name: "Properties", goals: goals.properties },
                  ]}
                  onChange={(next) => {
                    onChange(columns.map((it, place) => (place === index ? next : it.to)));
                  }}
                />
                {unused ? (
                  <p className="pt-1 text-xs wrap-anywhere text-muted-foreground">
                    {unused.count === 1 ? "1 value" : `${inFull(unused.count)} values`} cannot be
                    used, such as “{unused.example}”.
                  </p>
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

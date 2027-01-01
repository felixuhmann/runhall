import { IMPORT_DAYS } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { TextLink } from "@/components/common/text-link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { importPath } from "@/features/customers/model/address";
import { countRecords } from "@/features/customers/model/names";
import { importsQuery } from "@/features/sales-import/api/queries";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

export function RecentImports() {
  const { workspace } = useShell();
  const { data = [] } = useQuery(importsQuery(workspace.id));
  return data.length === 0 ? null : (
    <section aria-labelledby="recent-imports" className="grid gap-2">
      <h2 id="recent-imports" className="text-sm font-medium">
        Imports of the last {IMPORT_DAYS} days
      </h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>File</TableHead>
            <TableHead className="hidden sm:table-cell">Imported</TableHead>
            <TableHead className="hidden sm:table-cell">By</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((each) => (
            <TableRow key={each.id}>
              <TableCell className="w-full max-w-0">
                <TextLink
                  to={importPath(workspace.id, each.id)}
                  title={each.file}
                  className="block truncate font-medium"
                >
                  {each.file}
                </TextLink>
                <span className="block truncate text-xs text-muted-foreground">
                  {countRecords(each.kind, each.newCount)}
                  {each.isUndone ? " · undone" : ""}
                </span>
              </TableCell>
              <TableCell className="hidden sm:table-cell">{formatInstant(each.at)}</TableCell>
              <TableCell className="hidden max-w-40 truncate sm:table-cell">
                {each.by.name}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

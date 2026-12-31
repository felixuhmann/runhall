import type { SalesKind } from "@company/shared";
import { Download, MoreHorizontal, Upload } from "lucide-react";
import { Link } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useShell, useToday } from "@/hooks/use-shell";
import { newImportPath } from "@/features/customers/model/customers";
import { download } from "@/features/sales-import/model/sales-export";
import type { Table } from "@/features/sales-import/model/sales-export";

/** For a list that is empty. */
export function ImportButton({ kind }: { kind: SalesKind }) {
  const { workspace } = useShell();
  return (
    <LinkButton icon={Upload} variant="outline" size="sm" to={newImportPath(workspace.id, kind)}>
      Import from a CSV file
    </LinkButton>
  );
}

/** Brings a table in from a file, and saves the one that is seen as a file. */
export function ListMenu({
  kind,
  title,
  count,
  table,
}: {
  kind: SalesKind;
  /** That of the screen, for the name of the file. */
  title: string;
  count: number;
  table: () => Table;
}) {
  const { workspace } = useShell();
  const today = useToday();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
      >
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuItem render={<Link to={newImportPath(workspace.id, kind)} />}>
          <Upload />
          Import from a CSV file
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={count === 0}
          onClick={() => {
            download(`${title} ${today}`, table());
          }}
        >
          <Download />
          Export these {count.toLocaleString("en")} as CSV
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

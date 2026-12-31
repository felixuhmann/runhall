import { IMPORT_DAYS } from "@company/shared";
import type { SalesImportDetail } from "@company/shared";
import { Upload } from "lucide-react";
import { useParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { Screen } from "@/components/common/screen";
import { Shown } from "@/components/common/shown";
import { customersPath, newImportPath, salesPath } from "@/features/customers/model/address";
import { manyCustomers } from "@/features/customers/model/names";
import { customerIcon } from "@/features/customers/parts/icons";
import { importQuery } from "@/features/sales-import/api/queries";
import { ChangedSince } from "@/features/sales-import/components/changed-since";
import { ImportCounts } from "@/features/sales-import/components/import-counts";
import { ImportTitle } from "@/features/sales-import/components/import-title";
import { UndoImport } from "@/features/sales-import/components/undo-import";
import { trailTo } from "@/features/sales-import/model/address";
import { countsOf, newFieldsInWords } from "@/features/sales-import/model/sales-import";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

export function ImportedScreen() {
  const { workspace } = useShell();
  const { importId = "" } = useParams();
  return (
    <Shown query={importQuery(workspace.id, importId)} missing={<GoneImport />}>
      {(imported) => <Imported key={imported.id} imported={imported} />}
    </Shown>
  );
}

function GoneImport() {
  const { workspace } = useShell();
  return (
    <Screen title="Import" trail={[{ label: "Sales", to: salesPath(workspace.id) }]}>
      <p className="text-sm text-muted-foreground">
        This import is more than {IMPORT_DAYS} days old. What it brought in stays.
      </p>
    </Screen>
  );
}

function Imported({ imported }: { imported: SalesImportDetail }) {
  const { workspace } = useShell();
  const { id, kind, file, by, at, isUndone, daysLeft, changed } = imported;
  const many = manyCustomers[kind];
  const newFields = newFieldsInWords(imported);
  return (
    <Screen
      title="Import"
      trail={trailTo(workspace.id, kind)}
      actions={isUndone ? null : <UndoImport imported={imported} />}
    >
      <ImportTitle file={file}>
        {by.name} imported this on {formatInstant(at)}.{" "}
        {isUndone
          ? "It is undone."
          : `You can undo it for ${daysLeft === 1 ? "1 more day" : `${daysLeft} more days`}.`}
      </ImportTitle>
      <ImportCounts counts={countsOf(imported, kind)} />
      <div className="flex flex-wrap gap-2">
        <LinkButton icon={customerIcon[kind]} to={customersPath(workspace.id, kind)}>
          Open {many}
        </LinkButton>
        <LinkButton icon={Upload} variant="outline" to={newImportPath(workspace.id, kind)}>
          Import another file
        </LinkButton>
      </div>
      {newFields.length > 0 ? (
        <section aria-labelledby={`${id}-fields`} className="grid gap-2">
          <h3 id={`${id}-fields`} className="text-sm font-medium">
            New fields
          </h3>
          <p className="text-sm wrap-anywhere text-muted-foreground">{newFields.join(" ")}</p>
        </section>
      ) : null}
      {changed.length > 0 ? (
        <section aria-labelledby={`${id}-changed`} className="grid gap-2">
          <h3 id={`${id}-changed`} className="text-sm font-medium">
            {isUndone ? "These stayed" : "Undoing leaves these as they are"}
          </h3>
          <p className="text-sm text-muted-foreground">
            Somebody changed or used them since the import.
          </p>
          <ChangedSince changed={changed} />
        </section>
      ) : null}
    </Screen>
  );
}

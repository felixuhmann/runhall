import type { SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileUp, Upload, X } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { dealsQuery } from "@/features/deals/api/queries";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { useImportCheck } from "@/features/sales-import/hooks/use-import-check";
import { trailTo } from "@/features/sales-import/model/address";
import { countsOf, importAction, inFull } from "@/features/sales-import/model/sales-import";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { CompaniesTogether } from "./companies-together.tsx";
import { ImportColumns } from "./import-columns.tsx";
import { ImportCounts } from "./import-counts.tsx";
import { ImportStages } from "./import-stages.tsx";
import { ImportTitle } from "./import-title.tsx";
import { LeftOut } from "./left-out.tsx";

export function CheckFile({
  kind,
  fileId,
  onCancel,
}: {
  kind: SalesKind;
  fileId: string;
  onCancel: () => void;
}) {
  const { workspace } = useShell();
  const { query: fieldsQuery, fields } = useFields(kind);
  const { data: { stages } = { stages: [] } } = useQuery(dealsQuery(workspace.id));
  const { query, save, chooseColumns, chooseStage, start } = useImportCheck(kind, fileId);
  const { data: preview, isPlaceholderData, error } = query;
  const action = preview ? importAction(preview, kind) : null;
  return (
    <Screen
      title="Import"
      trail={trailTo(workspace.id, kind)}
      actions={
        <>
          <Button variant="ghost" size="sm" disabled={save.isPending} onClick={onCancel}>
            <X aria-hidden data-icon="inline-start" />
            Cancel
          </Button>
          <PendingButton
            icon={Upload}
            size="sm"
            pending={save.isPending}
            disabled={action === null || isPlaceholderData}
            onClick={start}
          >
            {save.isPending ? "Importing…" : (action ?? "Import")}
          </PendingButton>
        </>
      }
    >
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      {error ? <ErrorText>{explain(error)}</ErrorText> : null}
      {error && !preview ? (
        <div>
          <Button variant="outline" onClick={onCancel}>
            <FileUp aria-hidden data-icon="inline-start" />
            Choose another file
          </Button>
        </div>
      ) : (
        <Loaded query={fieldsQuery}>
          {() => (
            <Loaded query={query}>
              {(shown) => (
                <fieldset disabled={save.isPending} className="contents">
                  <ImportTitle file={shown.file}>
                    {shown.rowCount === 1 ? "1 row" : `${inFull(shown.rowCount)} rows`}. Check where
                    each column goes, then import.
                  </ImportTitle>
                  <ImportCounts counts={countsOf(shown, kind, shown)} isOld={isPlaceholderData} />
                  <ImportColumns
                    preview={shown}
                    kind={kind}
                    fields={fields}
                    onChange={chooseColumns}
                  />
                  {shown.stages.length > 0 ? (
                    <ImportStages preview={shown} stages={stages} onChange={chooseStage} />
                  ) : null}
                  <CompaniesTogether together={shown.together} />
                  <LeftOut preview={shown} kind={kind} />
                </fieldset>
              )}
            </Loaded>
          )}
        </Loaded>
      )}
    </Screen>
  );
}

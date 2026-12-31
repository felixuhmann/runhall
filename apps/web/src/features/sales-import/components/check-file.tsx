import type { PreviewImportInput, SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileUp, Upload, X } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { importPath } from "@/features/customers/model/address";
import { dealsQuery } from "@/features/deals/api/queries";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { useImportSales } from "@/features/sales-import/api/mutations";
import { importPreviewQuery } from "@/features/sales-import/api/queries";
import { trailTo } from "@/features/sales-import/model/address";
import { countsOf, importAction, inFull } from "@/features/sales-import/model/sales-import";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { isUnanswered } from "@/lib/api/refusal";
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
  const navigate = useNavigate();
  const [choice, setChoice] = useState<Pick<PreviewImportInput, "columns" | "stages">>({
    columns: null,
    stages: {},
  });
  // The same for every try with these choices, so that sending again after a lost answer imports once.
  const [id, setId] = useState(() => crypto.randomUUID());
  const { query: fieldsQuery, fields } = useFields(kind);
  const { data: { stages } = { stages: [] } } = useQuery(dealsQuery(workspace.id));
  const save = useImportSales(workspace.id);
  const query = useQuery({
    ...importPreviewQuery(workspace.id, { kind, fileId, ...choice }),
    // Until someone tries again, nobody knows whether the file is imported, and all of it could be known now.
    enabled: !save.isPending && !(save.error && isUnanswered(save.error)),
  });
  const { data: preview, isPlaceholderData, error } = query;
  const change = (next: Partial<typeof choice>) => {
    setChoice({ ...choice, ...next });
    setId(crypto.randomUUID());
    save.reset();
  };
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
            onClick={() => {
              if (preview) {
                save.mutate(
                  {
                    id,
                    kind,
                    fileId,
                    columns: preview.columns.map(({ to }) => to),
                    stages: choice.stages,
                  },
                  {
                    onSuccess: (made) => {
                      toast.success(`${made.file} is imported.`);
                      void navigate(importPath(workspace.id, made.id), { replace: true });
                    },
                  },
                );
              }
            }}
          >
            {save.isPending ? "Importing…" : (action ?? "Import")}
          </PendingButton>
        </>
      }
    >
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      {error && preview ? <ErrorText>{explain(error)}</ErrorText> : null}
      {error && !preview ? (
        <>
          <ErrorText>{explain(error)}</ErrorText>
          <div>
            <Button variant="outline" onClick={onCancel}>
              <FileUp aria-hidden data-icon="inline-start" />
              Choose another file
            </Button>
          </div>
        </>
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
                    onChange={(columns) => {
                      change({ columns });
                    }}
                  />
                  {shown.stages.length > 0 ? (
                    <ImportStages
                      preview={shown}
                      stages={stages}
                      onChange={(name, to) => {
                        const { [name.toLowerCase()]: _changed, ...others } = choice.stages;
                        change({
                          columns: shown.columns.map((column) => column.to),
                          stages: to === null ? others : { ...others, [name.toLowerCase()]: to },
                        });
                      }}
                    />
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

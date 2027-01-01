import type { PreviewImportInput, SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { importPath } from "@/features/customers/model/address";
import { useImportSales } from "@/features/sales-import/api/mutations";
import { importPreviewQuery } from "@/features/sales-import/api/queries";
import { useShell } from "@/hooks/use-shell";
import { isUnanswered } from "@/lib/api/refusal";

/** What an uploaded file would bring in with the choices so far, and what imports it. */
export function useImportCheck(kind: SalesKind, fileId: string) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [choice, setChoice] = useState<Pick<PreviewImportInput, "columns" | "stages">>({
    columns: null,
    stages: {},
  });
  // The same for every try with these choices, so that sending again after a lost answer imports once.
  const [id, setId] = useState(() => crypto.randomUUID());
  const save = useImportSales(workspace.id);
  const query = useQuery({
    ...importPreviewQuery(workspace.id, { kind, fileId, ...choice }),
    // Until someone tries again, nobody knows whether the file is imported, and all of it could be known now.
    enabled: !save.isPending && !(save.error && isUnanswered(save.error)),
  });
  const preview = query.data;
  const change = (next: Partial<typeof choice>) => {
    setChoice({ ...choice, ...next });
    setId(crypto.randomUUID());
    save.reset();
  };
  return {
    query,
    save,
    /** Where each column goes, in their order. */
    chooseColumns: (columns: Array<string | null>) => {
      change({ columns });
    },
    /** Where the deals of a stage in the file go. Null leaves them out. */
    chooseStage: (name: string, to: string | null) => {
      const { [name.toLowerCase()]: _changed, ...others } = choice.stages;
      change({
        columns: preview ? preview.columns.map((column) => column.to) : choice.columns,
        stages: to === null ? others : { ...others, [name.toLowerCase()]: to },
      });
    },
    start: () => {
      if (!preview) {
        return;
      }
      const columns = preview.columns.map(({ to }) => to);
      save.mutate(
        { id, kind, fileId, columns, stages: choice.stages },
        {
          onSuccess: (made) => {
            toast.success(`${made.file} is imported.`);
            void navigate(importPath(workspace.id, made.id), { replace: true });
          },
        },
      );
    },
  };
}

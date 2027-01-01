import type { SalesImportDetail } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { Button } from "@/components/ui/button";
import { useUndoImport } from "@/features/sales-import/api/mutations";
import { importQuery } from "@/features/sales-import/api/queries";
import { newFieldsInWords, newOnes, inFull } from "@/features/sales-import/model/sales-import";
import { useShell } from "@/hooks/use-shell";
import { ChangedSince } from "./changed-since.tsx";

export function UndoImport({ imported }: { imported: SalesImportDetail }) {
  const { workspace } = useShell();
  const [isOpen, setIsOpen] = useState(false);
  // Somebody can have changed something since this screen was opened.
  const { data = imported, isFetching, refetch } = useQuery(importQuery(workspace.id, imported.id));
  const undo = useUndoImport(workspace.id, imported.id);
  const gone = newOnes(data);
  const kept = data.changed.length;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          void refetch();
          setIsOpen(true);
        }}
      >
        <Undo2 aria-hidden data-icon="inline-start" />
        Undo import
      </Button>
      <Confirm
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        icon={Undo2}
        title={`Undo the import of ${imported.file}?`}
        body={[
          `${gone ? `This deletes the new ${gone} for good, and what` : "What"} the import filled in elsewhere is empty again.`,
          ...newFieldsInWords(data),
          ...(kept > 0
            ? [
                `${kept === 1 ? "The one below stays" : `The ${inFull(kept)} below stay`}, because somebody changed or used ${kept === 1 ? "it" : "them"} since.`,
              ]
            : []),
        ].join(" ")}
        details={kept > 0 ? <ChangedSince changed={data.changed} /> : undefined}
        isIncomplete={isFetching}
        action="Undo import"
        mutation={undo}
        onDone={() => {
          toast.success("The import is undone.");
        }}
      />
    </>
  );
}

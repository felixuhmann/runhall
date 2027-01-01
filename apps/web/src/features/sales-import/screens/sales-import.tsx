import type { SalesKind } from "@company/shared";
import { useState } from "react";
import { CheckFile } from "@/features/sales-import/components/check-file";
import { ChooseFile } from "@/features/sales-import/components/choose-file";

export function ImportScreen({ kind }: { kind: SalesKind }) {
  const [fileId, setFileId] = useState<string | null>(null);
  return fileId === null ? (
    <ChooseFile kind={kind} onFile={setFileId} />
  ) : (
    <CheckFile
      key={fileId}
      kind={kind}
      fileId={fileId}
      onCancel={() => {
        setFileId(null);
      }}
    />
  );
}

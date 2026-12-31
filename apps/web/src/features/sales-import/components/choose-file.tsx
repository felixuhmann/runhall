import { IMPORT_COLUMN_LIMIT, IMPORT_ROW_LIMIT, IMPORT_SIZE_LIMIT } from "@company/shared";
import type { SalesKind } from "@company/shared";
import { FileUp } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Segmented } from "@/components/common/segmented";
import { customerViewName, newImportPath } from "@/features/customers/model/address";
import { customerIcon } from "@/features/customers/parts/icons";
import { useUploadTable } from "@/features/sales-import/api/mutations";
import { trailTo } from "@/features/sales-import/model/address";
import { inFull } from "@/features/sales-import/model/sales-import";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { RecentImports } from "./recent-imports.tsx";

const limits = `Up to ${inFull(IMPORT_ROW_LIMIT)} rows, ${IMPORT_COLUMN_LIMIT} columns and ${IMPORT_SIZE_LIMIT / 1_000_000} MB.`;

export function ChooseFile({
  kind,
  onFile,
}: {
  kind: SalesKind;
  onFile: (fileId: string) => void;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const upload = useUploadTable(workspace.id, onFile);
  const take = (files: FileList | null) => {
    const file = files?.[0];
    if (file) {
      const isTooLarge = file.size > IMPORT_SIZE_LIMIT;
      setProblem(isTooLarge ? `This file is too large. ${limits}` : null);
      upload.reset();
      if (!isTooLarge) {
        upload.mutate(file);
      }
    }
  };
  const refusal = problem ?? (upload.error ? explain(upload.error) : null);
  return (
    <Screen
      title="Import"
      trail={trailTo(workspace.id, kind)}
      isDocument
      description="Bring in what you have in HubSpot, Pipedrive or a spreadsheet. Save it as CSV there first."
    >
      <div className="grid gap-2">
        <h2 className="text-sm font-medium">What each row is</h2>
        <Segmented
          label="What each row is"
          size="default"
          options={(["company", "contact", "deal"] as const).map((value) => {
            const Icon = customerIcon[value];
            return {
              value,
              name: (
                <>
                  <Icon aria-hidden data-icon="inline-start" />
                  {customerViewName[value].all}
                </>
              ),
            };
          })}
          value={kind}
          onChange={(next) => void navigate(newImportPath(workspace.id, next), { replace: true })}
        />
        <p className="text-sm text-muted-foreground">
          {kind === "company"
            ? "Companies are known by their domain, or else by their name."
            : kind === "contact"
              ? "Contacts are known by their email address. Their companies come along."
              : "Every deal needs a company and a stage. Its company comes along when it is new. Won and lost deals are left out."}
        </p>
      </div>
      <section
        aria-label="File"
        className="grid justify-items-center gap-3 rounded-xl border border-dashed px-4 py-10 text-center"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            // Without this, the browser opens the file.
            event.preventDefault();
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (!upload.isPending) {
            take(event.dataTransfer.files);
          }
        }}
      >
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,.txt,text/csv"
          aria-label="CSV file"
          className="sr-only"
          tabIndex={-1}
          onChange={({ target }) => {
            take(target.files);
            // The same file again counts as a choice too.
            target.value = "";
          }}
        />
        <PendingButton
          icon={FileUp}
          pending={upload.isPending}
          onClick={() => input.current?.click()}
        >
          {upload.isPending ? "Reading the file…" : "Choose a CSV file"}
        </PendingButton>
        <p className="text-sm text-muted-foreground">
          {limits} You check everything before anything is imported.
        </p>
      </section>
      {refusal ? <ErrorText>{refusal}</ErrorText> : null}
      <RecentImports />
    </Screen>
  );
}

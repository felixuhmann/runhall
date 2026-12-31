import { endpoints } from "@company/shared";
import type { ImportInput } from "@company/shared";
import { useMutation } from "@tanstack/react-query";
import { call, uploadFile } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

/** `onUploaded` gets the ID that the file has now. */
export const useUploadTable = (workspaceId: string, onUploaded: (fileId: string) => void) =>
  useMutation({
    mutationFn: (file: File) =>
      uploadFile(
        { workspaceId, fileId: crypto.randomUUID() },
        file,
        () => undefined,
        new AbortController().signal,
      ),
    onSuccess: ({ id }) => {
      onUploaded(id);
    },
  });

export const useImportSales = (workspaceId: string) =>
  useChange(workspaceId, (input: ImportInput) =>
    call(endpoints.importSales, { workspaceId }, input),
  );

export const useUndoImport = (workspaceId: string, importId: string) =>
  useChange(workspaceId, () => call(endpoints.undoImport, { workspaceId, importId }, null));

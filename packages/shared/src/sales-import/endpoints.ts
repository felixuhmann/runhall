import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import {
  importInput,
  importPreview,
  previewImportInput,
  salesImport,
  salesImportDetail,
} from "./import.ts";

const importPath = `${workspacePath}/sales-imports/:importId` as const;

export const salesImportEndpoints = {
  /**
   * What an import would do, without doing it. Needs a file that the caller uploaded. Answers
   * `file_unreadable` with the reason, and `invalid` when a column cannot go where it should.
   */
  previewImport: {
    method: "POST",
    path: `${workspacePath}/sales-imports/preview`,
    input: previewImportInput,
    output: importPreview,
  },
  /**
   * Writes everything or nothing. One that is there gets only what it does not have. It is no news
   * for anybody. Gives the first import for a repeated request. Answers as `previewImport`, and
   * `forbidden` for new fields unless the caller is the owner or an admin.
   */
  importSales: {
    method: "POST",
    path: `${workspacePath}/sales-imports`,
    input: importInput,
    output: salesImportDetail,
  },
  /** Those of the last 30 days, the last one first. */
  salesImports: {
    method: "GET",
    path: `${workspacePath}/sales-imports`,
    input: nothing,
    output: z.array(salesImport),
  },
  salesImport: { method: "GET", path: importPath, input: nothing, output: salesImportDetail },
  /** Leaves what somebody changed since. Everyone in the workspace can do it, once. */
  undoImport: {
    method: "POST",
    path: `${importPath}/undo`,
    input: nothing,
    output: salesImportDetail,
  },
} as const satisfies Endpoints;

import { z } from "zod";
import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import {
  importInput,
  importPreview,
  previewImportInput,
  salesImport,
  salesImportDetail,
} from "./import.ts";

const importPath = `${workspacePath}/sales-imports/:importId` as const;
const ofImport = inWorkspace.extend({ importId: id });

export const salesImports = {
  /**
   * What an import would do, without doing it. Needs a file that the caller uploaded. Answers
   * `file_unreadable` with the reason, and `invalid` when a column cannot go where it should.
   */
  preview: {
    method: "POST",
    path: `${workspacePath}/sales-imports/preview`,
    param: inWorkspace,
    json: previewImportInput,
    response: importPreview,
  },
  /**
   * Writes everything or nothing. One that is there gets only what it does not have. It is no news
   * for anybody. Gives the first import for a repeated request. Answers as `previewImport`, and
   * `forbidden` for new fields unless the caller is the owner or an admin.
   */
  start: {
    method: "POST",
    path: `${workspacePath}/sales-imports`,
    param: inWorkspace,
    json: importInput,
    response: salesImportDetail,
  },
  /** Those of the last 30 days, the last one first. */
  list: {
    method: "GET",
    path: `${workspacePath}/sales-imports`,
    param: inWorkspace,
    response: z.array(salesImport),
  },
  read: { method: "GET", path: importPath, param: ofImport, response: salesImportDetail },
  /** Leaves what somebody changed since. Everyone in the workspace can do it, once. */
  undo: {
    method: "POST",
    path: `${importPath}/undo`,
    param: ofImport,
    response: salesImportDetail,
  },
} as const satisfies Contracts;

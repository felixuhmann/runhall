import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { threadFile } from "./file.ts";

const filePath = `${workspacePath}/files/:fileId` as const;

export const filesEndpoints = {
  /**
   * The body is the file itself, and `FILE_NAME_HEADER` has its name. The client picks the ID, so
   * repeating the request returns the same file. Only the caller sees it until it is sent with a
   * message, and after a day without that it is deleted. Answers `file_too_large` above
   * `FILE_SIZE_LIMIT`.
   */
  uploadFile: { method: "PUT", path: filePath, input: nothing, output: threadFile },
  /** Always a download with the bytes of the file, never a page of this origin. */
  downloadFile: { method: "GET", path: filePath, input: nothing, output: z.unknown() },
} as const satisfies Endpoints;

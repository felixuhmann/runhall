import { inWorkspace, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { threadFile } from "./file.ts";

const filePath = `${workspacePath}/files/:fileId` as const;
const ofFile = inWorkspace.extend({ fileId: id });

export const files = {
  /**
   * The body is the file itself, and `FILE_NAME_HEADER` has its name. The client picks the ID, so
   * repeating the request returns the same file. Only the caller sees it until it is sent with a
   * message, and after a day without that it is deleted. Answers `file_too_large` above
   * `FILE_SIZE_LIMIT`.
   */
  upload: { method: "PUT", path: filePath, param: ofFile, response: threadFile },
  /** Always a download with the bytes of the file, never a page of this origin. */
  download: { method: "GET", path: filePath, param: ofFile },
} as const satisfies Contracts;

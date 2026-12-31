import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { createViewInput, renameViewInput, savedView, updateViewInput } from "./view.ts";

const viewPath = `${workspacePath}/views/:viewId` as const;
const ofView = inWorkspace.extend({ viewId: id });

export const views = {
  /** Gives the view that exists when the ID is there already. */
  create: {
    method: "POST",
    path: `${workspacePath}/views`,
    param: inWorkspace,
    json: createViewInput,
    response: savedView,
  },
  /** The last name wins. */
  rename: {
    method: "PATCH",
    path: viewPath,
    param: ofView,
    json: renameViewInput,
    response: savedView,
  },
  /**
   * Answers `changed_elsewhere` when someone saved other settings since `revision`. Saving what
   * already applies changes nothing.
   */
  update: {
    method: "PUT",
    path: `${viewPath}/settings`,
    param: ofView,
    json: updateViewInput,
    response: savedView,
  },
  /** For everyone, and nobody can undo that. The issues or deals in it stay as they are. */
  delete: { method: "DELETE", path: viewPath, param: ofView, response: nothing },
} as const satisfies Contracts;

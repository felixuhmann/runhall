import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { createViewInput, renameViewInput, savedView, updateViewInput } from "./view.ts";

const viewPath = `${workspacePath}/views/:viewId` as const;

export const viewsEndpoints = {
  /** Gives the view that exists when the ID is there already. */
  createView: {
    method: "POST",
    path: `${workspacePath}/views`,
    input: createViewInput,
    output: savedView,
  },
  /** The last name wins. */
  renameView: { method: "PATCH", path: viewPath, input: renameViewInput, output: savedView },
  /**
   * Answers `changed_elsewhere` when someone saved other settings since `revision`. Saving what
   * already applies changes nothing.
   */
  updateView: {
    method: "PUT",
    path: `${viewPath}/settings`,
    input: updateViewInput,
    output: savedView,
  },
  /** For everyone, and nobody can undo that. The issues or deals in it stay as they are. */
  deleteView: { method: "DELETE", path: viewPath, input: nothing, output: nothing },
} as const satisfies Endpoints;

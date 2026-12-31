import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import {
  completeInput,
  createPageInput,
  movePageInput,
  page,
  pageListItem,
  pageRevision,
  pageRevisionSummary,
  restoreRevisionInput,
  rewriteInput,
  savePageInput,
  setPageAccessInput,
  trashedPage,
  writtenText,
} from "./page.ts";

const pagePath = `${workspacePath}/pages/:pageId` as const;

export const pagesEndpoints = {
  /** Every page the caller can read, without those in Trash. */
  pages: {
    method: "GET",
    path: `${workspacePath}/pages`,
    input: nothing,
    output: z.array(pageListItem),
  },
  createPage: {
    method: "POST",
    path: `${workspacePath}/pages`,
    input: createPageInput,
    output: page,
  },
  /** The home page has the ID of its workspace. */
  page: { method: "GET", path: pagePath, input: nothing, output: page },
  /**
   * Puts the page below another one or at the top level, behind the page `afterId` as the acting
   * person sees them. Who can read it stays the same. Answers `changed_elsewhere` when that page is
   * no longer there, and gives the list of pages otherwise.
   */
  movePage: {
    method: "PUT",
    path: `${pagePath}/place`,
    input: movePageInput,
    output: z.array(pageListItem),
  },
  /**
   * Answers `changed_elsewhere` when someone saved after `baseRevision`. Saving what the page
   * already says changes nothing.
   */
  savePage: { method: "PATCH", path: pagePath, input: savePageInput, output: page },
  /**
   * Answers `changed_elsewhere` when the access is no longer `base`. Choosing what already applies
   * changes nothing.
   */
  setPageAccess: {
    method: "PUT",
    path: `${pagePath}/access`,
    input: setPageAccessInput,
    output: page,
  },
  /** Moves the page to Trash. */
  trashPage: { method: "DELETE", path: pagePath, input: nothing, output: nothing },
  restorePage: { method: "POST", path: `${pagePath}/restore`, input: nothing, output: page },
  trash: {
    method: "GET",
    path: `${workspacePath}/trash`,
    input: nothing,
    output: z.array(trashedPage),
  },
  /** Newest first, so the first one is current. */
  pageRevisions: {
    method: "GET",
    path: `${pagePath}/revisions`,
    input: nothing,
    output: z.array(pageRevisionSummary),
  },
  pageRevision: {
    method: "GET",
    path: `${pagePath}/revisions/:revision`,
    input: nothing,
    output: pageRevision,
  },
  /** Saves a new revision that says what this one did. Refuses like `savePage`. */
  restoreRevision: {
    method: "POST",
    path: `${pagePath}/revisions/:revision/restore`,
    input: restoreRevisionInput,
    output: page,
  },
  /**
   * Suggests how the text goes on, with the default model. The text is empty when there is nothing
   * to suggest, no model or no budget left.
   */
  completeText: {
    method: "POST",
    path: `${pagePath}/complete`,
    input: completeInput,
    output: writtenText,
  },
  /**
   * Changes a passage as asked, with the default model, and saves nothing. Answers `no_model`,
   * `budget_used_up`, `weekly_budget_used_up` or `model_failed` when there is no new text.
   */
  rewriteText: {
    method: "POST",
    path: `${pagePath}/rewrite`,
    input: rewriteInput,
    output: writtenText,
  },
} as const satisfies Endpoints;

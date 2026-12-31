import { z } from "zod";
import { countingNumber, inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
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
const ofPage = inWorkspace.extend({ pageId: id });
const ofRevision = ofPage.extend({ revision: countingNumber });

export const pages = {
  /** Every page the caller can read, without those in Trash. */
  list: {
    method: "GET",
    path: `${workspacePath}/pages`,
    param: inWorkspace,
    response: z.array(pageListItem),
  },
  create: {
    method: "POST",
    path: `${workspacePath}/pages`,
    param: inWorkspace,
    json: createPageInput,
    response: page,
  },
  /** The home page has the ID of its workspace. */
  read: { method: "GET", path: pagePath, param: ofPage, response: page },
  /**
   * Puts the page below another one or at the top level, behind the page `afterId` as the acting
   * person sees them. Who can read it stays the same. Answers `changed_elsewhere` when that page is
   * no longer there, and gives the list of pages otherwise.
   */
  move: {
    method: "PUT",
    path: `${pagePath}/place`,
    param: ofPage,
    json: movePageInput,
    response: z.array(pageListItem),
  },
  /**
   * Answers `changed_elsewhere` when someone saved after `baseRevision`. Saving what the page
   * already says changes nothing.
   */
  save: { method: "PATCH", path: pagePath, param: ofPage, json: savePageInput, response: page },
  /**
   * Answers `changed_elsewhere` when the access is no longer `base`. Choosing what already applies
   * changes nothing.
   */
  setAccess: {
    method: "PUT",
    path: `${pagePath}/access`,
    param: ofPage,
    json: setPageAccessInput,
    response: page,
  },
  /** Moves the page to Trash. */
  trash: { method: "DELETE", path: pagePath, param: ofPage, response: nothing },
  restore: { method: "POST", path: `${pagePath}/restore`, param: ofPage, response: page },
  listTrash: {
    method: "GET",
    path: `${workspacePath}/trash`,
    param: inWorkspace,
    response: z.array(trashedPage),
  },
  /** Newest first, so the first one is current. */
  listRevisions: {
    method: "GET",
    path: `${pagePath}/revisions`,
    param: ofPage,
    response: z.array(pageRevisionSummary),
  },
  readRevision: {
    method: "GET",
    path: `${pagePath}/revisions/:revision`,
    param: ofRevision,
    response: pageRevision,
  },
  /** Saves a new revision that says what this one did. Refuses like `savePage`. */
  restoreRevision: {
    method: "POST",
    path: `${pagePath}/revisions/:revision/restore`,
    param: ofRevision,
    json: restoreRevisionInput,
    response: page,
  },
  /**
   * Suggests how the text goes on, with the default model. The text is empty when there is nothing
   * to suggest, no model or no budget left.
   */
  complete: {
    method: "POST",
    path: `${pagePath}/complete`,
    param: ofPage,
    json: completeInput,
    response: writtenText,
  },
  /**
   * Changes a passage as asked, with the default model, and saves nothing. Answers `no_model`,
   * `budget_used_up`, `weekly_budget_used_up` or `model_failed` when there is no new text.
   */
  rewrite: {
    method: "POST",
    path: `${pagePath}/rewrite`,
    param: ofPage,
    json: rewriteInput,
    response: writtenText,
  },
} as const satisfies Contracts;

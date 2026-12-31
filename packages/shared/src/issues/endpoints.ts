import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { label } from "../names.ts";
import { createCommentInput, editCommentInput } from "./comment.ts";
import { issueList, issuesInput } from "./filter.ts";
import {
  changeIssueInput,
  createIssueInput,
  followInput,
  issue,
  readIssueInput,
  saveIssueTextInput,
  trashedIssue,
} from "./issue.ts";
import { createLabelInput, renameLabelInput } from "./label.ts";

const issuePath = `${workspacePath}/issues/:number` as const;
const labelPath = `${workspacePath}/labels/:labelId` as const;
const commentPath = `${issuePath}/comments/:commentId` as const;

export const issuesEndpoints = {
  /**
   * The short form of every issue, the newest first, or only of those that changed after `since`. An
   * issue can come again although nothing changed.
   */
  issues: {
    method: "POST",
    path: `${workspacePath}/issues/list`,
    input: issuesInput,
    output: issueList,
  },
  /**
   * A repeated request gives the issue as it is now. Answers `already_created` when it is in Trash,
   * and `invalid` when the assignee is no member or a label does not exist.
   */
  createIssue: {
    method: "POST",
    path: `${workspacePath}/issues`,
    input: createIssueInput,
    output: issue,
  },
  trashedIssues: {
    method: "GET",
    path: `${workspacePath}/issues/trash`,
    input: nothing,
    output: z.array(trashedIssue),
  },
  issue: { method: "GET", path: issuePath, input: nothing, output: issue },
  /** Title and text, with the answers of `savePage`. */
  saveIssueText: {
    method: "PUT",
    path: `${issuePath}/text`,
    input: saveIssueTextInput,
    output: issue,
  },
  /**
   * Answers `changed_elsewhere` when the property is no longer `from`. Choosing what already applies
   * changes nothing. Other properties do not matter. Answers `invalid` when the new assignee is no
   * member or the new label does not exist.
   */
  changeIssue: { method: "PATCH", path: issuePath, input: changeIssueInput, output: issue },
  /** Moves the issue to Trash. */
  trashIssue: { method: "DELETE", path: issuePath, input: nothing, output: nothing },
  restoreIssue: { method: "POST", path: `${issuePath}/restore`, input: nothing, output: issue },
  /**
   * A repeated request gives the issue as it is now, also once the comment was edited or deleted.
   * Answers `not_found` for a reply to a deleted comment, `invalid` for one to a reply or when it
   * names someone who is no member, and `already_created` when someone else used the ID.
   */
  createComment: {
    method: "POST",
    path: `${issuePath}/comments`,
    input: createCommentInput,
    output: issue,
  },
  /** Only for its author. It is no news for anybody. */
  editComment: { method: "PATCH", path: commentPath, input: editCommentInput, output: issue },
  /** Only for its author. Its replies stay. */
  deleteComment: { method: "DELETE", path: commentPath, input: nothing, output: issue },
  followIssue: { method: "PUT", path: `${issuePath}/following`, input: followInput, output: issue },
  /** Seeing it once clears the news on every device of the caller. */
  readIssueNews: {
    method: "POST",
    path: `${issuePath}/read`,
    input: readIssueInput,
    output: nothing,
  },

  /** By name. They are the same for issues and companies. */
  labels: {
    method: "GET",
    path: `${workspacePath}/labels`,
    input: nothing,
    output: z.array(label),
  },
  /** Gives the label that exists when the ID or the name is there already. */
  createLabel: {
    method: "POST",
    path: `${workspacePath}/labels`,
    input: createLabelInput,
    output: label,
  },
  /** Answers `label_exists` when another one has the name. */
  renameLabel: { method: "PATCH", path: labelPath, input: renameLabelInput, output: label },
  /** Takes it off every issue and every company. Nobody can undo that. */
  deleteLabel: { method: "DELETE", path: labelPath, input: nothing, output: nothing },
} as const satisfies Endpoints;

import { z } from "zod";
import { countingNumber, inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { label } from "../names.ts";
import { id } from "../primitives.ts";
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
const ofIssue = inWorkspace.extend({ number: countingNumber });
const ofLabel = inWorkspace.extend({ labelId: id });
const ofComment = ofIssue.extend({ commentId: id });

export const issues = {
  /**
   * The short form of every issue, the newest first, or only of those that changed after `since`. An
   * issue can come again although nothing changed.
   */
  list: {
    method: "POST",
    path: `${workspacePath}/issues/list`,
    param: inWorkspace,
    json: issuesInput,
    response: issueList,
  },
  /**
   * A repeated request gives the issue as it is now. Answers `already_created` when it is in Trash,
   * and `invalid` when the assignee is no member or a label does not exist.
   */
  create: {
    method: "POST",
    path: `${workspacePath}/issues`,
    param: inWorkspace,
    json: createIssueInput,
    response: issue,
  },
  listTrash: {
    method: "GET",
    path: `${workspacePath}/issues/trash`,
    param: inWorkspace,
    response: z.array(trashedIssue),
  },
  read: { method: "GET", path: issuePath, param: ofIssue, response: issue },
  /** Title and text, with the answers of `pages.save`. */
  saveText: {
    method: "PUT",
    path: `${issuePath}/text`,
    param: ofIssue,
    json: saveIssueTextInput,
    response: issue,
  },
  /**
   * Answers `changed_elsewhere` when the property is no longer `from`. Choosing what already applies
   * changes nothing. Other properties do not matter. Answers `invalid` when the new assignee is no
   * member or the new label does not exist.
   */
  change: {
    method: "PATCH",
    path: issuePath,
    param: ofIssue,
    json: changeIssueInput,
    response: issue,
  },
  /** Moves the issue to Trash. */
  trash: { method: "DELETE", path: issuePath, param: ofIssue, response: nothing },
  restore: { method: "POST", path: `${issuePath}/restore`, param: ofIssue, response: issue },
  /**
   * A repeated request gives the issue as it is now, also once the comment was edited or deleted.
   * Answers `not_found` for a reply to a deleted comment, `invalid` for one to a reply or when it
   * names someone who is no member, and `already_created` when someone else used the ID.
   */
  comment: {
    method: "POST",
    path: `${issuePath}/comments`,
    param: ofIssue,
    json: createCommentInput,
    response: issue,
  },
  /** Only for its author. It is no news for anybody. */
  editComment: {
    method: "PATCH",
    path: commentPath,
    param: ofComment,
    json: editCommentInput,
    response: issue,
  },
  /** Only for its author. Its replies stay. */
  deleteComment: { method: "DELETE", path: commentPath, param: ofComment, response: issue },
  follow: {
    method: "PUT",
    path: `${issuePath}/following`,
    param: ofIssue,
    json: followInput,
    response: issue,
  },
  /** Seeing it once clears the news on every device of the caller. */
  markRead: {
    method: "POST",
    path: `${issuePath}/read`,
    param: ofIssue,
    json: readIssueInput,
    response: nothing,
  },
} as const satisfies Contracts;

export const labels = {
  /** By name. They are the same for issues and companies. */
  list: {
    method: "GET",
    path: `${workspacePath}/labels`,
    param: inWorkspace,
    response: z.array(label),
  },
  /** Gives the label that exists when the ID or the name is there already. */
  create: {
    method: "POST",
    path: `${workspacePath}/labels`,
    param: inWorkspace,
    json: createLabelInput,
    response: label,
  },
  /** Answers `label_exists` when another one has the name. */
  rename: {
    method: "PATCH",
    path: labelPath,
    param: ofLabel,
    json: renameLabelInput,
    response: label,
  },
  /** Takes it off every issue and every company. Nobody can undo that. */
  delete: { method: "DELETE", path: labelPath, param: ofLabel, response: nothing },
} as const satisfies Contracts;

import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { saveIssueText } from "./change.service.ts";
import { deleteComment, editComment, followIssue, readIssueNews } from "./comments.service.ts";
import { createIssue } from "./create.service.ts";
import { listTrashedIssues, readIssue, restoreIssue, trashIssue } from "./issues.service.ts";
import { createLabel, deleteLabel, listLabels, renameLabel } from "./labels.service.ts";
import { listIssues } from "./list.service.ts";
import { changeIssue, createComment } from "./work.service.ts";

const { issues, labels } = api;

export const issueRoutes = new Hono<AppEnv>();

issueRoutes.post(
  issues.list.path,
  defineHandler(issues.list)(({ var: { runtime, actor } }, { param, json }) =>
    listIssues(runtime, actor, param.workspaceId, json.since),
  ),
);
issueRoutes.post(
  issues.create.path,
  defineHandler(issues.create)(({ var: { runtime, actor } }, { param, json }) =>
    createIssue(runtime, actor, param.workspaceId, json),
  ),
);
// Ahead of the issue, whose path fits it too.
issueRoutes.get(
  issues.listTrash.path,
  defineHandler(issues.listTrash)(({ var: { runtime, actor } }, { param }) =>
    listTrashedIssues(runtime, actor, param.workspaceId),
  ),
);
issueRoutes.get(
  issues.read.path,
  defineHandler(issues.read)(({ var: { runtime, actor } }, { param }) =>
    readIssue(runtime, actor, param),
  ),
);
issueRoutes.put(
  issues.saveText.path,
  defineHandler(issues.saveText)(({ var: { runtime, actor } }, { param, json }) =>
    saveIssueText(runtime, actor, param, json),
  ),
);
issueRoutes.patch(
  issues.change.path,
  defineHandler(issues.change)(({ var: { runtime, actor } }, { param, json }) =>
    changeIssue(runtime, actor, param, json),
  ),
);
issueRoutes.delete(
  issues.trash.path,
  defineHandler(issues.trash)(({ var: { runtime, actor } }, { param }) =>
    trashIssue(runtime, actor, param),
  ),
);
issueRoutes.post(
  issues.restore.path,
  defineHandler(issues.restore)(({ var: { runtime, actor } }, { param }) =>
    restoreIssue(runtime, actor, param),
  ),
);
issueRoutes.get(
  labels.list.path,
  defineHandler(labels.list)(({ var: { runtime, actor } }, { param }) =>
    listLabels(runtime, actor, param.workspaceId),
  ),
);
issueRoutes.post(
  labels.create.path,
  defineHandler(labels.create)(({ var: { runtime, actor } }, { param, json }) =>
    createLabel(runtime, actor, param.workspaceId, json),
  ),
);
issueRoutes.patch(
  labels.rename.path,
  defineHandler(labels.rename)(({ var: { runtime, actor } }, { param, json }) =>
    renameLabel(runtime, actor, param, json.name),
  ),
);
issueRoutes.delete(
  labels.delete.path,
  defineHandler(labels.delete)(({ var: { runtime, actor } }, { param }) =>
    deleteLabel(runtime, actor, param),
  ),
);
issueRoutes.post(
  issues.comment.path,
  defineHandler(issues.comment)(({ var: { runtime, actor } }, { param, json }) =>
    createComment(runtime, actor, param, json),
  ),
);
issueRoutes.patch(
  issues.editComment.path,
  defineHandler(issues.editComment)(({ var: { runtime, actor } }, { param, json }) =>
    editComment(runtime, actor, param, json),
  ),
);
issueRoutes.delete(
  issues.deleteComment.path,
  defineHandler(issues.deleteComment)(({ var: { runtime, actor } }, { param }) =>
    deleteComment(runtime, actor, param),
  ),
);
issueRoutes.put(
  issues.follow.path,
  defineHandler(issues.follow)(({ var: { runtime, actor } }, { param, json }) =>
    followIssue(runtime, actor, param, json),
  ),
);
issueRoutes.post(
  issues.markRead.path,
  defineHandler(issues.markRead)(({ var: { runtime, actor } }, { param, json }) =>
    readIssueNews(runtime, actor, param, json),
  ),
);

import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { setPageAccess } from "./access.service.ts";
import {
  createPage,
  listPages,
  listTrash,
  movePage,
  readPage,
  restorePage,
  trashPage,
} from "./pages.service.ts";
import { listRevisions, readRevision, restoreRevision, savePage } from "./revisions.service.ts";
import { complete, rewrite } from "./writing.service.ts";

const { pages } = api;

export const pageRoutes = new Hono<AppEnv>();

pageRoutes.get(
  pages.list.path,
  defineHandler(pages.list)(({ var: { runtime, actor } }, { param }) =>
    listPages(runtime, actor, param.workspaceId),
  ),
);
pageRoutes.post(
  pages.create.path,
  defineHandler(pages.create)(({ var: { runtime, actor } }, { param, json }) =>
    createPage(runtime, actor, param.workspaceId, json),
  ),
);
pageRoutes.get(
  pages.read.path,
  defineHandler(pages.read)(({ var: { runtime, actor } }, { param }) =>
    readPage(runtime, actor, param),
  ),
);
pageRoutes.put(
  pages.move.path,
  defineHandler(pages.move)(({ var: { runtime, actor } }, { param, json }) =>
    movePage(runtime, actor, param, json),
  ),
);
pageRoutes.patch(
  pages.save.path,
  defineHandler(pages.save)(({ var: { runtime, actor } }, { param, json }) =>
    savePage(runtime, actor, param, json),
  ),
);
pageRoutes.put(
  pages.setAccess.path,
  defineHandler(pages.setAccess)(({ var: { runtime, actor } }, { param, json }) =>
    setPageAccess(runtime, actor, param, json),
  ),
);
pageRoutes.delete(
  pages.trash.path,
  defineHandler(pages.trash)(({ var: { runtime, actor } }, { param }) =>
    trashPage(runtime, actor, param),
  ),
);
pageRoutes.post(
  pages.restore.path,
  defineHandler(pages.restore)(({ var: { runtime, actor } }, { param }) =>
    restorePage(runtime, actor, param),
  ),
);
pageRoutes.get(
  pages.listTrash.path,
  defineHandler(pages.listTrash)(({ var: { runtime, actor } }, { param }) =>
    listTrash(runtime, actor, param.workspaceId),
  ),
);
pageRoutes.get(
  pages.listRevisions.path,
  defineHandler(pages.listRevisions)(({ var: { runtime, actor } }, { param }) =>
    listRevisions(runtime, actor, param),
  ),
);
pageRoutes.get(
  pages.readRevision.path,
  defineHandler(pages.readRevision)(({ var: { runtime, actor } }, { param }) =>
    readRevision(runtime, actor, param, param.revision),
  ),
);
pageRoutes.post(
  pages.restoreRevision.path,
  defineHandler(pages.restoreRevision)(({ var: { runtime, actor } }, { param, json }) =>
    restoreRevision(runtime, actor, param, param.revision, json.baseRevision),
  ),
);
pageRoutes.post(
  pages.complete.path,
  defineHandler(pages.complete)(({ req, var: { runtime, actor, closing } }, { param, json }) =>
    complete(
      runtime,
      actor,
      { ...param, signal: AbortSignal.any([closing, req.raw.signal]) },
      json,
    ),
  ),
);
pageRoutes.post(
  pages.rewrite.path,
  defineHandler(pages.rewrite)(({ req, var: { runtime, actor, closing } }, { param, json }) =>
    rewrite(runtime, actor, { ...param, signal: AbortSignal.any([closing, req.raw.signal]) }, json),
  ),
);

import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import {
  importSales,
  listImports,
  previewImport,
  readImport,
  undoImport,
} from "./sales-import.service.ts";

const { salesImports } = api;

export const salesImportRoutes = new Hono<AppEnv>();

salesImportRoutes.post(
  salesImports.preview.path,
  defineHandler(salesImports.preview)(({ var: { runtime, actor } }, { param, json }) =>
    previewImport(runtime, actor, param.workspaceId, json),
  ),
);
salesImportRoutes.post(
  salesImports.start.path,
  defineHandler(salesImports.start)(({ var: { runtime, actor } }, { param, json }) =>
    importSales(runtime, actor, param.workspaceId, json),
  ),
);
salesImportRoutes.get(
  salesImports.list.path,
  defineHandler(salesImports.list)(({ var: { runtime, actor } }, { param }) =>
    listImports(runtime, actor, param.workspaceId),
  ),
);
salesImportRoutes.get(
  salesImports.read.path,
  defineHandler(salesImports.read)(({ var: { runtime, actor } }, { param }) =>
    readImport(runtime, actor, param),
  ),
);
salesImportRoutes.post(
  salesImports.undo.path,
  defineHandler(salesImports.undo)(({ var: { runtime, actor } }, { param }) =>
    undoImport(runtime, actor, param),
  ),
);

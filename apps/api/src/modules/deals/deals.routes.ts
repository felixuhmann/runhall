import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { trashCustomer } from "../customers/trash.service.ts";
import { changeDeal } from "./change.service.ts";
import { closeDeal } from "./closing.service.ts";
import { createDeal, listDeals, readDeal, restoreDeal } from "./deals.service.ts";
import { renewDeal } from "./renewal.service.ts";

const { deals } = api;

const aDeal = ({ workspaceId, dealId }: { workspaceId: string; dealId: string }) =>
  ({ workspaceId, kind: "deal", id: dealId }) as const;

export const dealRoutes = new Hono<AppEnv>();

dealRoutes.get(
  deals.list.path,
  defineHandler(deals.list)(({ var: { runtime, actor } }, { param }) =>
    listDeals(runtime, actor, param.workspaceId),
  ),
);
dealRoutes.post(
  deals.create.path,
  defineHandler(deals.create)(({ var: { runtime, actor } }, { param, json }) =>
    createDeal(runtime, actor, param.workspaceId, json),
  ),
);
dealRoutes.get(
  deals.read.path,
  defineHandler(deals.read)(({ var: { runtime, actor } }, { param }) =>
    readDeal(runtime, actor, aDeal(param)),
  ),
);
dealRoutes.patch(
  deals.change.path,
  defineHandler(deals.change)(({ var: { runtime, actor } }, { param, json }) =>
    changeDeal(runtime, actor, aDeal(param), json),
  ),
);
dealRoutes.post(
  deals.close.path,
  defineHandler(deals.close)(({ var: { runtime, actor } }, { param, json }) =>
    closeDeal(runtime, actor, aDeal(param), json),
  ),
);
dealRoutes.post(
  deals.startRenewal.path,
  defineHandler(deals.startRenewal)(({ var: { runtime, actor } }, { param, json }) =>
    renewDeal(runtime, actor, aDeal(param), json),
  ),
);
dealRoutes.delete(
  deals.trash.path,
  defineHandler(deals.trash)(({ var: { runtime, actor } }, { param }) =>
    trashCustomer(runtime, actor, aDeal(param)),
  ),
);
dealRoutes.post(
  deals.restore.path,
  defineHandler(deals.restore)(({ var: { runtime, actor } }, { param }) =>
    restoreDeal(runtime, actor, aDeal(param)),
  ),
);

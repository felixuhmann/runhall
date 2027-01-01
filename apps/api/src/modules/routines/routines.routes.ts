import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { listWatchable } from "../tools/watchable.service.ts";
import { listAgentRoutines, listRoutines, readHistory, readRoutine } from "./overview.service.ts";
import { changeRoutine, markRoutineRead, startRoutine } from "./routines.service.ts";
import { createRoutine, editRoutine } from "./save.service.ts";
import { dismissSuggestion, listSuggestions, readSuggestion } from "./suggestions.service.ts";
import { listTrashedRoutines, restoreRoutine, trashRoutine } from "./trash.service.ts";

const { routines } = api;

export const routineRoutes = new Hono<AppEnv>();

routineRoutes.get(
  routines.listOfAgent.path,
  defineHandler(routines.listOfAgent)(({ var: { runtime, actor } }, { param }) =>
    listAgentRoutines(runtime, actor, param),
  ),
);
routineRoutes.get(
  routines.listWatchable.path,
  defineHandler(routines.listWatchable)(({ var: { runtime, actor } }, { param }) =>
    listWatchable(runtime, actor, param),
  ),
);
routineRoutes.get(
  routines.list.path,
  defineHandler(routines.list)(({ var: { runtime, actor } }, { param }) =>
    listRoutines(runtime, actor, param),
  ),
);
routineRoutes.get(
  routines.listSuggestions.path,
  defineHandler(routines.listSuggestions)(({ var: { runtime, actor } }, { param }) =>
    listSuggestions(runtime, actor, param),
  ),
);
routineRoutes.get(
  routines.readSuggestion.path,
  defineHandler(routines.readSuggestion)(({ var: { runtime, actor } }, { param }) =>
    readSuggestion(runtime, actor, param),
  ),
);
routineRoutes.delete(
  routines.dismissSuggestion.path,
  defineHandler(routines.dismissSuggestion)(({ var: { runtime, actor } }, { param }) =>
    dismissSuggestion(runtime, actor, param),
  ),
);
routineRoutes.post(
  routines.create.path,
  defineHandler(routines.create)(({ var: { runtime, actor, closing } }, { param, json }) =>
    createRoutine(runtime, actor, param, json, closing),
  ),
);
routineRoutes.get(
  routines.listTrash.path,
  defineHandler(routines.listTrash)(({ var: { runtime, actor } }, { param }) =>
    listTrashedRoutines(runtime, actor, param),
  ),
);
routineRoutes.post(
  routines.readHistory.path,
  defineHandler(routines.readHistory)(({ var: { runtime, actor } }, { param, json }) =>
    readHistory(runtime, actor, param, json),
  ),
);
routineRoutes.get(
  routines.read.path,
  defineHandler(routines.read)(({ var: { runtime, actor } }, { param }) =>
    readRoutine(runtime, actor, param),
  ),
);
routineRoutes.patch(
  routines.edit.path,
  defineHandler(routines.edit)(({ var: { runtime, actor, closing } }, { param, json }) =>
    editRoutine(runtime, actor, param, json, closing),
  ),
);
routineRoutes.patch(
  routines.change.path,
  defineHandler(routines.change)(({ var: { runtime, actor } }, { param, json }) =>
    changeRoutine(runtime, actor, param, json.change),
  ),
);
routineRoutes.post(
  routines.start.path,
  defineHandler(routines.start)(({ var: { runtime, actor } }, { param, json }) =>
    startRoutine(runtime, actor, param, json.runId),
  ),
);
routineRoutes.delete(
  routines.trash.path,
  defineHandler(routines.trash)(({ var: { runtime, actor } }, { param }) =>
    trashRoutine(runtime, actor, param),
  ),
);
routineRoutes.post(
  routines.restore.path,
  defineHandler(routines.restore)(({ var: { runtime, actor } }, { param }) =>
    restoreRoutine(runtime, actor, param),
  ),
);
routineRoutes.post(
  routines.markRead.path,
  defineHandler(routines.markRead)(({ var: { runtime, actor } }, { param, json }) =>
    markRoutineRead(runtime, actor, param, json),
  ),
);

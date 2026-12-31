import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { readCommand, stopCommand } from "../computers/watched-commands.service.ts";
import { readRequest } from "../inbox/inbox.service.ts";
import { continueTask, stopRun, stopTask } from "../threads/conversations.service.ts";
import { allowInRoutine, askAgain, decide } from "./decide.service.ts";
import { readRequestContent } from "./requests.service.ts";

const { requests, runs, tasks, commands } = api;

export const runRoutes = new Hono<AppEnv>();

runRoutes.get(
  requests.readCard.path,
  defineHandler(requests.readCard)(({ var: { runtime, actor } }, { param }) =>
    readRequest(runtime, actor, param),
  ),
);
runRoutes.get(
  requests.readContent.path,
  defineHandler(requests.readContent)(({ var: { runtime, actor } }, { param }) =>
    readRequestContent(runtime, actor, param),
  ),
);
runRoutes.post(
  requests.decide.path,
  defineHandler(requests.decide)(({ var: { runtime, actor } }, { param, json }) =>
    decide(runtime, actor, param, json),
  ),
);
runRoutes.post(
  requests.allowInRoutine.path,
  defineHandler(requests.allowInRoutine)(({ var: { runtime, actor } }, { param }) =>
    allowInRoutine(runtime, actor, param),
  ),
);
runRoutes.post(
  requests.askAgain.path,
  defineHandler(requests.askAgain)(({ var: { runtime, actor } }, { param }) =>
    askAgain(runtime, actor, param),
  ),
);
runRoutes.post(
  tasks.stop.path,
  defineHandler(tasks.stop)(({ var: { runtime, actor } }, { param }) =>
    stopTask(runtime, actor, param),
  ),
);
runRoutes.post(
  tasks.continue.path,
  defineHandler(tasks.continue)(({ var: { runtime, actor } }, { param }) =>
    continueTask(runtime, actor, param),
  ),
);
runRoutes.post(
  runs.stop.path,
  defineHandler(runs.stop)(({ var: { runtime, actor } }, { param, json }) =>
    stopRun(runtime, actor, param, json),
  ),
);
runRoutes.get(
  commands.read.path,
  defineHandler(commands.read)(({ var: { runtime, actor } }, { param }) =>
    readCommand(runtime, actor, param),
  ),
);
runRoutes.post(
  commands.stop.path,
  defineHandler(commands.stop)(({ var: { runtime, actor } }, { param }) =>
    stopCommand(runtime, actor, param),
  ),
);

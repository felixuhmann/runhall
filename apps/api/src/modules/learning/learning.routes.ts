import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { setLearns } from "../agents/agents.service.ts";
import {
  answerDraft,
  cancelRecording,
  discardRecording,
  finishRecording,
  listRecordings,
  readRecording,
  retryDraft,
  saveDraft,
  startRecording,
} from "./recordings.service.ts";
import { undoLesson } from "./undo.service.ts";

const { learning, recordings } = api;

export const learningRoutes = new Hono<AppEnv>();

learningRoutes.put(
  learning.setLearns.path,
  defineHandler(learning.setLearns)(({ var: { runtime, actor } }, { param, json }) =>
    setLearns(runtime, actor, param, json.learns),
  ),
);
learningRoutes.post(
  learning.undoLesson.path,
  defineHandler(learning.undoLesson)(({ var: { runtime, actor } }, { param }) =>
    undoLesson(runtime, actor, param, param.position),
  ),
);
learningRoutes.put(
  recordings.start.path,
  defineHandler(recordings.start)(({ var: { runtime, actor } }, { param }) =>
    startRecording(runtime, actor, param),
  ),
);
learningRoutes.post(
  recordings.finish.path,
  defineHandler(recordings.finish)(({ var: { runtime, actor } }, { param }) =>
    finishRecording(runtime, actor, param),
  ),
);
learningRoutes.delete(
  recordings.cancel.path,
  defineHandler(recordings.cancel)(({ var: { runtime, actor } }, { param }) =>
    cancelRecording(runtime, actor, param),
  ),
);
learningRoutes.get(
  recordings.list.path,
  defineHandler(recordings.list)(({ var: { runtime, actor } }, { param }) =>
    listRecordings(runtime, actor, param),
  ),
);
learningRoutes.get(
  recordings.read.path,
  defineHandler(recordings.read)(({ var: { runtime, actor } }, { param }) =>
    readRecording(runtime, actor, param),
  ),
);
learningRoutes.post(
  recordings.answerDraft.path,
  defineHandler(recordings.answerDraft)(({ var: { runtime, actor } }, { param, json }) =>
    answerDraft(runtime, actor, param, json),
  ),
);
learningRoutes.post(
  recordings.retryDraft.path,
  defineHandler(recordings.retryDraft)(({ var: { runtime, actor } }, { param }) =>
    retryDraft(runtime, actor, param),
  ),
);
learningRoutes.post(
  recordings.saveDraft.path,
  defineHandler(recordings.saveDraft)(({ var: { runtime, actor } }, { param, json }) =>
    saveDraft(runtime, actor, param, json),
  ),
);
learningRoutes.delete(
  recordings.discard.path,
  defineHandler(recordings.discard)(({ var: { runtime, actor } }, { param }) =>
    discardRecording(runtime, actor, param),
  ),
);

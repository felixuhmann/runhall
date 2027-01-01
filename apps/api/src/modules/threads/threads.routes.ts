import { api, countingNumber } from "@company/shared";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { isSignedIn } from "../../app/live.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { isProblem } from "../../platform/problem.ts";
import { markRead } from "../inbox/inbox.service.ts";
import { ask } from "./ask.service.ts";
import { continueOnCompany } from "./continue.service.ts";
import { readConversation, readStepResults } from "./conversations.service.ts";
import { followConversation } from "./follow.service.ts";
import { say } from "./say.service.ts";
import { previewShare, shareThread } from "./sharing.service.ts";
import { listThreadPeople, listThreads, organizeThread, readThread } from "./threads.service.ts";

const { threads, conversations } = api;

export const threadRoutes = new Hono<AppEnv>();

threadRoutes.post(
  threads.list.path,
  defineHandler(threads.list)(({ var: { runtime, actor } }, { param, json }) =>
    listThreads(runtime, actor, param.workspaceId, json),
  ),
);
threadRoutes.get(
  threads.read.path,
  defineHandler(threads.read)(({ var: { runtime, actor } }, { param }) =>
    readThread(runtime, actor, param),
  ),
);
threadRoutes.get(
  threads.listPeople.path,
  defineHandler(threads.listPeople)(({ var: { runtime, actor } }, { param }) =>
    listThreadPeople(runtime, actor, param),
  ),
);
threadRoutes.post(
  threads.organize.path,
  defineHandler(threads.organize)(({ var: { runtime, actor } }, { param, json }) =>
    organizeThread(runtime, actor, param, json),
  ),
);
threadRoutes.post(
  threads.markRead.path,
  defineHandler(threads.markRead)(({ var: { runtime, actor } }, { param, json }) =>
    markRead(runtime, actor, param, json),
  ),
);
threadRoutes.put(
  conversations.ask.path,
  defineHandler(conversations.ask)(({ var: { runtime, actor } }, { param, json }) =>
    ask(runtime, actor, param, json),
  ),
);
threadRoutes.get(
  conversations.read.path,
  defineHandler(conversations.read)(({ var: { runtime, actor } }, { param }) =>
    readConversation(runtime, actor, param),
  ),
);
threadRoutes.get(
  conversations.readStepResults.path,
  defineHandler(conversations.readStepResults)(({ var: { runtime, actor } }, { param }) =>
    readStepResults(runtime, actor, param, param.position),
  ),
);
threadRoutes.get(
  conversations.stream.path,
  defineHandler(conversations.stream)(async (c, { param }) => {
    const { runtime, actor, closing } = c.var;
    const gone = new AbortController();
    const updates = followConversation(runtime, actor, param, {
      after: countingNumber.safeParse(c.req.header("last-event-id")).data ?? 0,
      signal: AbortSignal.any([closing, gone.signal]),
    });
    // The first look decides whether there is a stream or a normal failure.
    let update = await updates.next();
    // Asks reverse proxies such as nginx to pass each event on at once.
    c.header("x-accel-buffering", "no");
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => {
        gone.abort();
      });
      try {
        for (; !update.done; update = await updates.next()) {
          if (!(await isSignedIn(c))) {
            return;
          }
          if (update.value) {
            const { position, conversation } = update.value;
            await stream.writeSSE({ id: String(position), data: JSON.stringify(conversation) });
          }
        }
      } catch (error) {
        if (!isProblem(error)) {
          logFailure("Following a conversation failed", error);
        }
      }
    });
  }),
);
threadRoutes.post(
  conversations.say.path,
  defineHandler(conversations.say)(({ var: { runtime, actor } }, { param, json }) =>
    say(runtime, actor, param, json),
  ),
);
threadRoutes.post(
  threads.previewShare.path,
  defineHandler(threads.previewShare)(({ var: { runtime, actor } }, { param, json }) =>
    previewShare(runtime, actor, param, json),
  ),
);
threadRoutes.post(
  threads.share.path,
  defineHandler(threads.share)(({ var: { runtime, actor } }, { param, json }) =>
    shareThread(runtime, actor, param, json),
  ),
);
threadRoutes.post(
  threads.continueOnCompany.path,
  defineHandler(threads.continueOnCompany)(({ var: { runtime, actor } }, { param, json }) =>
    continueOnCompany(runtime, actor, param, json),
  ),
);

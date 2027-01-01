import { api, SKILL_MEGABYTES, FILE_SIZE_LIMIT } from "@company/shared";
import type { ProblemCode } from "@company/shared";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { purgeHourly } from "../database/purge.ts";
import { accountRoutes } from "../modules/accounts/accounts.routes.ts";
import { CLIENT_ADDRESS_HEADER } from "../modules/accounts/auth.service.ts";
import { agentRoutes } from "../modules/agents/agents.routes.ts";
import { computerRoutes } from "../modules/computers/computers.routes.ts";
import { connectionRoutes } from "../modules/connections/connections.routes.ts";
import { customerRoutes } from "../modules/customers/customers.routes.ts";
import { dealRoutes } from "../modules/deals/deals.routes.ts";
import { deviceRoutes } from "../modules/devices/devices.routes.ts";
import type { RunnerFiles } from "../modules/devices/devices.service.ts";
import { deviceSockets } from "../modules/devices/sockets.routes.ts";
import { fileRoutes } from "../modules/files/files.routes.ts";
import { inboxRoutes } from "../modules/inbox/inbox.routes.ts";
import { issueRoutes } from "../modules/issues/issues.routes.ts";
import { learningRoutes } from "../modules/learning/learning.routes.ts";
import { modelRoutes } from "../modules/models/models.routes.ts";
import { pageRoutes } from "../modules/pages/pages.routes.ts";
import { projectRoutes } from "../modules/projects/projects.routes.ts";
import { healthOf } from "../modules/routines/clock.service.ts";
import { routineRoutes } from "../modules/routines/routines.routes.ts";
import { runRoutes } from "../modules/runs/runs.routes.ts";
import { salesActivityRoutes } from "../modules/sales-activity/sales-activity.routes.ts";
import { salesFieldRoutes } from "../modules/sales-fields/sales-fields.routes.ts";
import { salesImportRoutes } from "../modules/sales-import/sales-import.routes.ts";
import { searchRoutes } from "../modules/search/search.routes.ts";
import { skillRoutes } from "../modules/skills/skills.routes.ts";
import { threadRoutes } from "../modules/threads/threads.routes.ts";
import { toolRoutes } from "../modules/tools/tools.routes.ts";
import { viewRoutes } from "../modules/views/views.routes.ts";
import { workspaceRoutes } from "../modules/workspaces/workspaces.routes.ts";
import { onError } from "../platform/http/errors.ts";
import { Problem } from "../platform/problem.ts";
import { closeRuntime, createRuntime } from "./create-runtime.ts";
import type { RuntimeOptions } from "./create-runtime.ts";
import { createEmailLimits } from "./email-limits.ts";
import { defineOpenHandler } from "./handler.ts";
import type { AppEnv } from "./handler.ts";

const { health } = api;

export interface AppOptions extends RuntimeOptions {
  /** The header a trusted proxy sets to the client's address. Leave it out without a proxy. */
  clientIpHeader?: string | undefined;
  runner: RunnerFiles;
}

/** Fits the longest page a browser can send, with three bytes for each character. */
const MAX_BODY = 512 * 1024;
/** Fits the largest folder of a skill in Base64. */
const MAX_SKILL_BODY = 28 * 1024 * 1024;
const SKILL_PATH = /^\/api\/workspaces\/[^/]+\/(?:skills|skill-sources|recordings)\//u;
const FILE_PATH = /^\/api\/workspaces\/[^/]+\/files\/[^/]+$/u;

const limitTo = (maxSize: number, code: ProblemCode) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new Problem(code);
    },
  });
const limitBody = limitTo(MAX_BODY, "invalid");
const limitFile = limitTo(FILE_SIZE_LIMIT, "file_too_large");

export function createApp({ clientIpHeader, runner, ...options }: AppOptions) {
  const runtime = createRuntime(options);
  const streams = new AbortController();
  const emailLimits = createEmailLimits();
  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.notFound(() => {
    throw new Problem("not_found");
  });
  const limitSkill = bodyLimit({
    maxSize: MAX_SKILL_BODY,
    onError: () => {
      throw new Problem("skill_refused", {
        detail: `These files are larger than ${SKILL_MEGABYTES} MB together.`,
      });
    },
  });
  app.use((c, next) => {
    c.set("runtime", runtime);
    c.set("hasLimits", options.rateLimit);
    c.set("emailLimits", emailLimits);
    c.set("closing", streams.signal);
    const { path } = c.req;
    if (FILE_PATH.test(path)) {
      return limitFile(c, next);
    }
    return SKILL_PATH.test(path) ? limitSkill(c, next) : limitBody(c, next);
  });

  const clientAddress = (c: Context<AppEnv, string>) =>
    clientIpHeader ? c.req.header(clientIpHeader) : getConnInfo(c).remote.address;

  app.on(["GET", "POST"], "/api/auth/*", (c) => {
    const headers = new Headers(c.req.raw.headers);
    headers.set(CLIENT_ADDRESS_HEADER, clientAddress(c) ?? "");
    return runtime.auth.handler(new Request(c.req.raw, { headers }));
  });

  const sockets = deviceSockets(runtime);
  for (const routes of [
    accountRoutes,
    agentRoutes,
    computerRoutes,
    connectionRoutes,
    customerRoutes,
    dealRoutes,
    deviceRoutes({ clientAddress: (c) => clientAddress(c) ?? "", runner, sockets }),
    fileRoutes,
    inboxRoutes,
    issueRoutes,
    learningRoutes,
    modelRoutes,
    pageRoutes,
    projectRoutes,
    routineRoutes,
    runRoutes,
    salesActivityRoutes,
    salesFieldRoutes,
    salesImportRoutes,
    searchRoutes,
    skillRoutes,
    threadRoutes,
    toolRoutes,
    viewRoutes,
    workspaceRoutes,
  ]) {
    app.route("/", routes);
  }

  app.get(health.read.path, defineOpenHandler(health.read)(healthOf(runtime.database)));
  return {
    app,
    /** Lets the server close. Browsers and computers connect again on their own. */
    endStreams: () => {
      streams.abort();
      void sockets.stop();
    },
    startJobs: () => purgeHourly(runtime.database),
    close: async () => {
      await sockets.stop();
      await closeRuntime(runtime);
    },
  };
}

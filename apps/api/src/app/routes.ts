import {
  DEVICE_HEADER,
  DEVICE_REQUEST_MINUTES,
  endpoints,
  FILE_NAME_HEADER,
  RUNNER_PATH,
  RUNNER_VERSION_HEADER,
  uuid,
} from "@company/shared";
import type { PathParam } from "@company/shared";
import { upgradeWebSocket } from "@hono/node-server";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { rateLimiter } from "hono-rate-limiter";
import { streamSSE } from "hono/streaming";
import { WebSocket } from "ws";
import { z } from "zod";
import { editInstallation, signUpsOn } from "../modules/accounts/installation.service.ts";
import {
  acceptInvitation,
  previewInvitation,
  signUpInvited,
} from "../modules/accounts/joining.service.ts";
import {
  deleteAgent,
  listAgents,
  readAgent,
  readAgentChanges,
  setAgentRoles,
  setLearns,
  shareAgent,
  stopSharingAgent,
  updateAgent,
} from "../modules/agents/agents.service.ts";
import { createAgent, setAgentTools, saveAgent } from "../modules/agents/change.service.ts";
import { readNote, saveNote } from "../modules/agents/notes.service.ts";
import { listAgentVersions, restoreAgent } from "../modules/agents/versions.service.ts";
import {
  readComputer,
  resetComputer,
  wakeComputer,
} from "../modules/computers/computers.service.ts";
import { desktopFor, relay, screenFor } from "../modules/computers/desktop.service.ts";
import { readCommand, stopCommand } from "../modules/computers/watched-commands.service.ts";
import { changeAccount } from "../modules/connections/accounts.service.ts";
import {
  listServers,
  addServer,
  removeServer,
  beginSignIn,
  finishSignIn,
} from "../modules/connections/connections.service.ts";
import { callbackPath } from "../modules/connections/oauth.client.ts";
import {
  changeCompany,
  createCompany,
  listCompanies,
  readCompany,
} from "../modules/customers/companies.service.ts";
import {
  changeContact,
  createContact,
  deleteContact,
  listContacts,
  readContact,
} from "../modules/customers/contacts.service.ts";
import { mergeCompanies, mergeContacts, previewMerge } from "../modules/customers/merge.service.ts";
import {
  listTrashedCustomers,
  restoreCompany,
  restoreContact,
  trashCustomer,
} from "../modules/customers/trash.service.ts";
import { closeDeal, renewDeal } from "../modules/deals/closing.service.ts";
import {
  changeDeal,
  createDeal,
  listDeals,
  readDeal,
  restoreDeal,
} from "../modules/deals/deals.service.ts";
import {
  allowDevice,
  deviceOf,
  disconnectDevice,
  listDevices,
  readDeviceRequest,
  readDeviceState,
  refreshDevice,
  refuseDevice,
  requestDevice,
} from "../modules/devices/devices.service.ts";
import type { RunnerFiles } from "../modules/devices/devices.service.ts";
import { readPlanUsage } from "../modules/devices/plan-usage.service.ts";
import type { deviceSockets } from "../modules/devices/sockets.routes.ts";
import { downloadFile, uploadFile } from "../modules/files/files.service.ts";
import { markRead, readInbox, readRequest } from "../modules/inbox/inbox.service.ts";
import { saveIssueText } from "../modules/issues/change.service.ts";
import {
  deleteComment,
  editComment,
  followIssue,
  readIssueNews,
} from "../modules/issues/comments.service.ts";
import { createIssue } from "../modules/issues/create.service.ts";
import {
  listTrashedIssues,
  readIssue,
  restoreIssue,
  trashIssue,
} from "../modules/issues/issues.service.ts";
import {
  createLabel,
  deleteLabel,
  listLabels,
  renameLabel,
} from "../modules/issues/labels.service.ts";
import { listIssues } from "../modules/issues/list.service.ts";
import { changeIssue, createComment } from "../modules/issues/work.service.ts";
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
} from "../modules/learning/recordings.service.ts";
import { undoLesson } from "../modules/learning/undo.service.ts";
import {
  addModel,
  listChoices,
  listModels,
  listOffered,
  removeModel,
  pickDefaultModel,
  removeConnection,
  saveConnection,
  setBudget,
} from "../modules/models/models.service.ts";
import { readBudget, setPersonBudget } from "../modules/models/person-budgets.service.ts";
import { readOwnUsage, readSpending } from "../modules/models/spending.service.ts";
import {
  createPage,
  listPages,
  listRevisions,
  listTrash,
  movePage,
  readPage,
  readRevision,
  restorePage,
  restoreRevision,
  savePage,
  setPageAccess,
  trashPage,
} from "../modules/pages/pages.service.ts";
import { complete, rewrite } from "../modules/pages/writing.service.ts";
import { changeProject } from "../modules/projects/change.service.ts";
import {
  createProject,
  listObjectives,
  listProjects,
  listTrashedProjects,
  listUpdates,
  postUpdate,
  readProject,
  restoreProject,
  trashProject,
} from "../modules/projects/projects.service.ts";
import { healthOf } from "../modules/routines/clock.service.ts";
import {
  listAgentRoutines,
  listRoutines,
  readHistory,
  readRoutine,
} from "../modules/routines/overview.service.ts";
import {
  changeRoutine,
  markRoutineRead,
  startRoutine,
} from "../modules/routines/routines.service.ts";
import {
  listTrashedRoutines,
  restoreRoutine,
  trashRoutine,
} from "../modules/routines/trash.service.ts";
import { allowInRoutine, askAgain, decide } from "../modules/runs/decide.service.ts";
import { readRequestContent } from "../modules/runs/requests.service.ts";
import {
  changeActivity,
  deleteActivity,
  followSales,
  readSalesNews,
} from "../modules/sales-activity/sales-activity.service.ts";
import { logActivity } from "../modules/sales-activity/work.service.ts";
import { countFieldUses, listFields } from "../modules/sales-fields/sales-fields.service.ts";
import { changeSalesSettings } from "../modules/sales-fields/settings.service.ts";
import {
  importSales,
  listImports,
  previewImport,
  readImport,
  undoImport,
} from "../modules/sales-import/sales-import.service.ts";
import { search } from "../modules/search/search.service.ts";
import { copySkill, createSkill, saveSkill } from "../modules/skills/change.service.ts";
import { installSkills, previewSkills } from "../modules/skills/install.service.ts";
import { listPlugins, removePlugin } from "../modules/skills/plugins.service.ts";
import {
  archiveSkill,
  listAllSkills,
  makeTeamSkill,
  readSkill,
  setSkillForAll,
  switchSkillOf,
  unarchiveSkill,
} from "../modules/skills/skills.service.ts";
import {
  applySkillUpdate,
  checkSkill,
  readSkillUpdate,
} from "../modules/skills/updates.service.ts";
import {
  listSkillVersions,
  readSkillFile,
  readSkillVersion,
  restoreSkill,
  zipSkill,
} from "../modules/skills/versions.service.ts";
import {
  ask,
  followConversation,
  listMentions,
  readConversation,
  readStepResults,
  say,
  stopRun,
  continueOnCompany,
  continueTask,
  stopTask,
} from "../modules/threads/conversations.service.ts";
import { previewShare, shareThread } from "../modules/threads/sharing.service.ts";
import {
  listThreadPeople,
  listThreads,
  organizeThread,
  readThread,
} from "../modules/threads/threads.service.ts";
import { listTools, setTool, skillServers } from "../modules/tools/tools.service.ts";
import { createView, deleteView, renameView, updateView } from "../modules/views/views.service.ts";
import {
  changeRole,
  invite,
  listPeople,
  removeMember,
  resendInvitation,
  revokeInvitation,
  sendPasswordReset,
  transferOwnership,
} from "../modules/workspaces/people.service.ts";
import { deleteReadRole, saveReadRole } from "../modules/workspaces/read-roles.service.ts";
import {
  createWorkspace,
  deleteWorkspace,
  editWorkspace,
  me,
  readWorkspace,
} from "../modules/workspaces/workspaces.service.ts";
import { logFailure } from "../platform/failure-log.ts";
import { isProblem, Problem } from "../platform/problem.ts";
import type { AppEnv } from "./http.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Endpoint<Path extends string, Input extends z.ZodType, Output extends z.ZodType> {
  method: string;
  path: Path;
  input: Input;
  output: Output;
}

interface Call<Path extends string, Input extends z.ZodType> {
  input: z.output<Input>;
  /** What the names in the path stand for, already checked. */
  params: Record<PathParam<Path>, string>;
  /** Aborts when the caller hangs up. */
  signal: AbortSignal;
}

const countingNumber = z.string().regex(/^[1-9]\d{0,8}$/u);
/** The names in a path that stand for a counting number. All others stand for an ID. */
const numbers = new Set(["revision", "position", "number"]);
/** The service knows which names there are. */
const names = new Set(["tool", "commandId"]);
const schemaOf = (param: string) =>
  numbers.has(param) ? countingNumber : names.has(param) ? z.string() : uuid;

const issueIn = ({ workspaceId, number }: Record<"workspaceId" | "number", string>) => ({
  workspaceId,
  number: Number(number),
});

function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const { data, error } = schema.safeParse(value);
  if (error) {
    throw new Problem("invalid");
  }
  return data;
}

/** A browser cannot send this content type across origins without asking first. */
async function readBody<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.output<S>> {
  if (!c.req.header("content-type")?.startsWith("application/json")) {
    throw new Problem("invalid");
  }
  const text = await c.req.text();
  try {
    return parse(schema, JSON.parse(text));
  } catch {
    throw new Problem("invalid");
  }
}

async function readCall<Path extends string, Input extends z.ZodType>(
  c: Context<AppEnv>,
  schema: Input,
): Promise<Call<Path, Input>> {
  const input = schema.type === "null" ? parse(schema, null) : await readBody(c, schema);
  const params: Record<string, string> = Object.fromEntries(
    Object.entries(c.req.param()).map(([name, value]) => {
      const { data, error } = schemaOf(name).safeParse(value);
      if (error) {
        throw new Problem("not_found");
      }
      return [name, data];
    }),
  );
  return { input, params, signal: c.req.raw.signal };
}

function decodeName(header: string | undefined): string {
  try {
    return parse(z.string().min(1), decodeURIComponent(header ?? ""));
  } catch {
    throw new Problem("invalid");
  }
}

/** Instead of a session. It never stands in an address, which servers write into their logs. */
function deviceKey(c: Context<AppEnv>): string {
  const [, key] = /^Bearer (\S+)$/u.exec(c.req.header("authorization") ?? "") ?? [];
  if (!key) {
    throw new Problem("unauthenticated");
  }
  return key;
}

interface Guards {
  authenticate: MiddlewareHandler<AppEnv>;
  /** For streams, which outlive the check at their start. */
  isSignedIn: (c: Context<AppEnv>) => Promise<boolean>;
  /**
   * Caps the emails one person can send to others, and the computers that one address can ask to
   * connect. Counts are kept in this process.
   */
  rateLimit: boolean;
  clientAddress: (c: Context<AppEnv>) => string;
  runner: RunnerFiles;
  sockets: ReturnType<typeof deviceSockets>;
  closing: AbortSignal;
}

/** What a path about a project or an objective is about. */
const aProject = ({ workspaceId, projectId }: { workspaceId: string; projectId: string }) =>
  ({ workspaceId, kind: "project", id: projectId }) as const;
const anObjective = ({ workspaceId, objectiveId }: { workspaceId: string; objectiveId: string }) =>
  ({ workspaceId, kind: "objective", id: objectiveId }) as const;
const aCompany = ({ workspaceId, companyId }: { workspaceId: string; companyId: string }) =>
  ({ workspaceId, kind: "company", id: companyId }) as const;
const aContact = ({ workspaceId, contactId }: { workspaceId: string; contactId: string }) =>
  ({ workspaceId, kind: "contact", id: contactId }) as const;
const aDeal = ({ workspaceId, dealId }: { workspaceId: string; dealId: string }) =>
  ({ workspaceId, kind: "deal", id: dealId }) as const;

export function registerRoutes(
  app: Hono<AppEnv>,
  runtime: Runtime,
  { authenticate, isSignedIn, rateLimit, clientAddress, runner, sockets, closing }: Guards,
) {
  function open<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
    endpoint: Endpoint<Path, Input, Output>,
    handle: (call: Call<Path, Input>) => Promise<z.output<Output>>,
  ) {
    app.on(endpoint.method, endpoint.path, async (c) =>
      c.json(await handle(await readCall(c, endpoint.input))),
    );
  }

  function signedIn<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
    endpoint: Endpoint<Path, Input, Output>,
    handle: (actor: Actor, call: Call<Path, Input>) => Promise<z.output<Output>>,
    ...limits: Array<MiddlewareHandler<AppEnv>>
  ) {
    app.on(endpoint.method, endpoint.path, authenticate, ...limits, async (c) =>
      c.json(await handle(c.get("actor"), await readCall(c, endpoint.input))),
    );
  }

  signedIn(endpoints.mcpServers, (actor, { params }) =>
    listServers(runtime, actor.id, params.workspaceId),
  );
  signedIn(endpoints.skillServers, (actor, { params }) => skillServers(runtime, actor.id, params));
  signedIn(endpoints.agentServers, (actor, { params }) =>
    listServers(runtime, actor.id, params.workspaceId, params.agentId),
  );
  signedIn(endpoints.addServer, (actor, { params, input }) =>
    addServer(runtime, actor.id, params, input),
  );
  signedIn(endpoints.removeServer, (actor, { params }) => removeServer(runtime, actor.id, params));
  signedIn(endpoints.plugins, (actor, { params }) =>
    listPlugins(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.removePlugin, (actor, { input, params }) =>
    removePlugin(runtime, actor, params, input),
  );
  signedIn(endpoints.changeAccount, (actor, { params, input, signal }) =>
    changeAccount(runtime, actor.id, params, input, signal),
  );
  signedIn(endpoints.setAgentTools, (actor, { params, input }) =>
    setAgentTools(runtime, actor, params, input),
  );
  const connect = endpoints.connectAccount;
  app.on(connect.method, connect.path, authenticate, async (c) => {
    c.header("cache-control", "no-store");
    const { params, input, signal } = await readCall<typeof connect.path, typeof connect.input>(
      c,
      connect.input,
    );
    return c.json(
      await beginSignIn(runtime, c.get("actor").id, c.get("sessionId"), params, input, signal),
    );
  });
  app.get(callbackPath, async (c) => {
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
    const user = await runtime.auth.getSession({
      headers: c.req.raw.headers,
      query: { disableRefresh: true },
    });
    if (!user) {
      return c.redirect("/sign-in", 303);
    }
    return c.redirect(
      await finishSignIn(
        runtime,
        user.user.id,
        user.session.id,
        new URL(c.req.url).searchParams,
        c.req.raw.signal,
      ),
      303,
    );
  });

  const emailLimit = (limit: number, keyOf: (c: Context<AppEnv>) => Promise<string> | string) =>
    rateLimiter<AppEnv>({
      windowMs: 60 * 60 * 1000,
      limit,
      keyGenerator: keyOf,
      skip: () => !rateLimit,
      skipFailedRequests: true,
      handler: () => {
        throw new Problem("too_many_emails");
      },
    });
  const perSender = emailLimit(30, (c) => c.get("actor").id);

  /** For a request that emails someone else. `recipient` names that person in any stable way. */
  function emailing<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
    endpoint: Endpoint<Path, Input, Output>,
    recipient: (call: Call<Path, Input>) => string,
    handle: (actor: Actor, call: Call<Path, Input>) => Promise<z.output<Output>>,
  ) {
    const perRecipient = emailLimit(
      5,
      async (c) => c.get("actor").id + " " + recipient(await readCall(c, endpoint.input)),
    );
    signedIn(endpoint, handle, perSender, perRecipient);
  }

  signedIn(endpoints.me, (actor) => me(runtime, actor));
  signedIn(endpoints.setTimeZone, async (actor, { input }) => {
    await runtime.database.accounts.setTimeZone(actor.id, input.timeZone);
    return null;
  });

  open(endpoints.signUpPolicy, async () => ({ signUps: await signUpsOn(runtime.database) }));
  signedIn(endpoints.editInstallation, (actor, { input }) =>
    editInstallation(runtime, actor, input),
  );

  signedIn(endpoints.createWorkspace, (actor, { input, params }) =>
    createWorkspace(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.workspace, (actor, { params }) =>
    readWorkspace(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.editWorkspace, (actor, { input, params }) =>
    editWorkspace(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.deleteWorkspace, (actor, { params }) =>
    deleteWorkspace(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.transferOwnership, (actor, { input, params }) =>
    transferOwnership(runtime, actor, { ...params, userId: input.userId }),
  );

  signedIn(endpoints.people, (actor, { params }) => listPeople(runtime, actor, params.workspaceId));
  signedIn(endpoints.personBudget, (actor, { params }) => readBudget(runtime, actor, params));
  signedIn(endpoints.setPersonBudget, (actor, { input, params }) =>
    setPersonBudget(runtime, actor, params, input.budget),
  );
  signedIn(endpoints.spending, (actor, { input, params }) =>
    readSpending(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.ownUsage, (actor, { input, params }) =>
    readOwnUsage(runtime, actor, params.workspaceId, input.month),
  );
  signedIn(endpoints.planUsage, (actor, { input, params }) =>
    readPlanUsage(runtime, actor, params.workspaceId, input.period),
  );
  signedIn(endpoints.changeRole, (actor, { input, params }) =>
    changeRole(runtime, actor, params, input.role),
  );
  signedIn(endpoints.removeMember, (actor, { params }) => removeMember(runtime, actor, params));
  emailing(
    endpoints.sendPasswordReset,
    ({ params }) => params.userId,
    (actor, { params }) => sendPasswordReset(runtime, actor, params),
  );
  emailing(
    endpoints.invite,
    ({ input }) => input.email,
    (actor, { input, params }) => invite(runtime, actor, params.workspaceId, input),
  );
  emailing(
    endpoints.resendInvitation,
    ({ params }) => params.invitationId,
    (actor, { params }) =>
      resendInvitation(runtime, actor, params.workspaceId, params.invitationId),
  );
  signedIn(endpoints.revokeInvitation, (actor, { params }) =>
    revokeInvitation(runtime, actor, params.workspaceId, params.invitationId),
  );

  signedIn(endpoints.saveReadRole, (actor, { input, params }) =>
    saveReadRole(runtime, actor, params, input),
  );
  signedIn(endpoints.deleteReadRole, (actor, { params }) => deleteReadRole(runtime, actor, params));

  signedIn(endpoints.issues, (actor, { input, params }) =>
    listIssues(runtime, actor, params.workspaceId, input.since),
  );
  signedIn(endpoints.createIssue, (actor, { input, params }) =>
    createIssue(runtime, actor, params.workspaceId, input),
  );
  // Ahead of the issue, whose path fits it too.
  signedIn(endpoints.trashedIssues, (actor, { params }) =>
    listTrashedIssues(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.issue, (actor, { params }) => readIssue(runtime, actor, issueIn(params)));
  signedIn(endpoints.saveIssueText, (actor, { input, params }) =>
    saveIssueText(runtime, actor, issueIn(params), input),
  );
  signedIn(endpoints.changeIssue, (actor, { input, params }) =>
    changeIssue(runtime, actor, issueIn(params), input),
  );
  signedIn(endpoints.trashIssue, (actor, { params }) =>
    trashIssue(runtime, actor, issueIn(params)),
  );
  signedIn(endpoints.restoreIssue, (actor, { params }) =>
    restoreIssue(runtime, actor, issueIn(params)),
  );
  signedIn(endpoints.labels, (actor, { params }) => listLabels(runtime, actor, params.workspaceId));
  signedIn(endpoints.createLabel, (actor, { input, params }) =>
    createLabel(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.renameLabel, (actor, { input, params }) =>
    renameLabel(runtime, actor, params, input.name),
  );
  signedIn(endpoints.deleteLabel, (actor, { params }) => deleteLabel(runtime, actor, params));
  signedIn(endpoints.createView, (actor, { input, params }) =>
    createView(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.renameView, (actor, { input, params }) =>
    renameView(runtime, actor, params, input.name),
  );
  signedIn(endpoints.updateView, (actor, { input, params }) =>
    updateView(runtime, actor, params, input),
  );
  signedIn(endpoints.deleteView, (actor, { params }) => deleteView(runtime, actor, params));
  signedIn(endpoints.createComment, (actor, { input, params }) =>
    createComment(runtime, actor, issueIn(params), input),
  );
  signedIn(endpoints.editComment, (actor, { input, params }) =>
    editComment(runtime, actor, { ...issueIn(params), commentId: params.commentId }, input),
  );
  signedIn(endpoints.deleteComment, (actor, { params }) =>
    deleteComment(runtime, actor, { ...issueIn(params), commentId: params.commentId }),
  );
  signedIn(endpoints.followIssue, (actor, { input, params }) =>
    followIssue(runtime, actor, issueIn(params), input),
  );
  signedIn(endpoints.readIssueNews, (actor, { input, params }) =>
    readIssueNews(runtime, actor, issueIn(params), input),
  );

  signedIn(endpoints.projects, (actor, { params }) =>
    listProjects(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.objectives, (actor, { params }) =>
    listObjectives(runtime, actor, params.workspaceId),
  );
  // Ahead of the project, whose path fits it too.
  signedIn(endpoints.trashedProjects, (actor, { params }) =>
    listTrashedProjects(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.createProject, (actor, { input, params }) =>
    createProject(runtime, actor, { ...params, kind: "project" }, input),
  );
  signedIn(endpoints.createObjective, (actor, { input, params }) =>
    createProject(runtime, actor, { ...params, kind: "objective" }, { ...input, companyId: null }),
  );
  signedIn(endpoints.project, (actor, { params }) => readProject(runtime, actor, aProject(params)));
  signedIn(endpoints.objective, (actor, { params }) =>
    readProject(runtime, actor, anObjective(params)),
  );
  signedIn(endpoints.changeProject, (actor, { input, params }) =>
    changeProject(runtime, actor, aProject(params), input),
  );
  signedIn(endpoints.changeObjective, (actor, { input, params }) =>
    changeProject(runtime, actor, anObjective(params), input),
  );
  signedIn(endpoints.trashProject, (actor, { params }) =>
    trashProject(runtime, actor, aProject(params)),
  );
  signedIn(endpoints.trashObjective, (actor, { params }) =>
    trashProject(runtime, actor, anObjective(params)),
  );
  signedIn(endpoints.restoreProject, (actor, { params }) =>
    restoreProject(runtime, actor, aProject(params)),
  );
  signedIn(endpoints.restoreObjective, (actor, { params }) =>
    restoreProject(runtime, actor, anObjective(params)),
  );
  signedIn(endpoints.projectUpdates, (actor, { params }) =>
    listUpdates(runtime, actor, aProject(params)),
  );
  signedIn(endpoints.objectiveUpdates, (actor, { params }) =>
    listUpdates(runtime, actor, anObjective(params)),
  );
  signedIn(endpoints.postProjectUpdate, (actor, { input, params }) =>
    postUpdate(runtime, actor, aProject(params), input),
  );
  signedIn(endpoints.postObjectiveUpdate, (actor, { input, params }) =>
    postUpdate(runtime, actor, anObjective(params), input),
  );

  signedIn(endpoints.companies, (actor, { params }) =>
    listCompanies(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.createCompany, (actor, { input, params }) =>
    createCompany(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.company, (actor, { params }) => readCompany(runtime, actor, aCompany(params)));
  signedIn(endpoints.changeCompany, (actor, { input, params }) =>
    changeCompany(runtime, actor, aCompany(params), input),
  );
  signedIn(endpoints.trashCompany, (actor, { params }) =>
    trashCustomer(runtime, actor, aCompany(params)),
  );
  signedIn(endpoints.restoreCompany, (actor, { params }) =>
    restoreCompany(runtime, actor, aCompany(params)),
  );
  signedIn(endpoints.previewCompanyMerge, (actor, { params }) =>
    previewMerge(runtime, actor, "company", { ...aCompany(params), otherId: params.otherId }),
  );
  signedIn(endpoints.mergeCompanies, (actor, { input, params }) =>
    mergeCompanies(runtime, actor, { ...aCompany(params), otherId: params.otherId }, input),
  );
  signedIn(endpoints.contacts, (actor, { params }) =>
    listContacts(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.createContact, (actor, { input, params }) =>
    createContact(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.contact, (actor, { params }) => readContact(runtime, actor, aContact(params)));
  signedIn(endpoints.changeContact, (actor, { input, params }) =>
    changeContact(runtime, actor, aContact(params), input),
  );
  signedIn(endpoints.trashContact, (actor, { params }) =>
    trashCustomer(runtime, actor, aContact(params)),
  );
  signedIn(endpoints.restoreContact, (actor, { params }) =>
    restoreContact(runtime, actor, aContact(params)),
  );
  signedIn(endpoints.previewContactMerge, (actor, { params }) =>
    previewMerge(runtime, actor, "contact", { ...aContact(params), otherId: params.otherId }),
  );
  signedIn(endpoints.mergeContacts, (actor, { input, params }) =>
    mergeContacts(runtime, actor, { ...aContact(params), otherId: params.otherId }, input),
  );
  signedIn(endpoints.deleteContact, (actor, { params }) =>
    deleteContact(runtime, actor, aContact(params)),
  );
  signedIn(endpoints.deals, (actor, { params }) => listDeals(runtime, actor, params.workspaceId));
  signedIn(endpoints.createDeal, (actor, { input, params }) =>
    createDeal(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.deal, (actor, { params }) => readDeal(runtime, actor, aDeal(params)));
  signedIn(endpoints.changeDeal, (actor, { input, params }) =>
    changeDeal(runtime, actor, aDeal(params), input),
  );
  signedIn(endpoints.closeDeal, (actor, { input, params }) =>
    closeDeal(runtime, actor, aDeal(params), input),
  );
  signedIn(endpoints.startRenewal, (actor, { input, params }) =>
    renewDeal(runtime, actor, aDeal(params), input),
  );
  signedIn(endpoints.trashDeal, (actor, { params }) =>
    trashCustomer(runtime, actor, aDeal(params)),
  );
  signedIn(endpoints.restoreDeal, (actor, { params }) =>
    restoreDeal(runtime, actor, aDeal(params)),
  );
  signedIn(endpoints.salesFields, (actor, { params }) =>
    listFields(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.fieldUses, (actor, { params }) =>
    countFieldUses(runtime, actor, params.workspaceId, params.fieldId),
  );
  signedIn(endpoints.changeSalesSettings, (actor, { input, params }) =>
    changeSalesSettings(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.logActivity, (actor, { input, params }) =>
    logActivity(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.changeActivity, (actor, { input, params }) =>
    changeActivity(runtime, actor, params, input),
  );
  signedIn(endpoints.deleteActivity, (actor, { params }) => deleteActivity(runtime, actor, params));
  signedIn(endpoints.followSales, (actor, { input, params }) =>
    followSales(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.readSalesNews, (actor, { input, params }) =>
    readSalesNews(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.previewImport, (actor, { input, params }) =>
    previewImport(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.importSales, (actor, { input, params }) =>
    importSales(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.salesImports, (actor, { params }) =>
    listImports(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.salesImport, (actor, { params }) => readImport(runtime, actor, params));
  signedIn(endpoints.undoImport, (actor, { params }) => undoImport(runtime, actor, params));
  signedIn(endpoints.trashedCustomers, (actor, { params }) =>
    listTrashedCustomers(runtime, actor, params.workspaceId),
  );

  signedIn(endpoints.pages, (actor, { params }) => listPages(runtime, actor, params.workspaceId));
  signedIn(endpoints.createPage, (actor, { input, params }) =>
    createPage(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.page, (actor, { params }) => readPage(runtime, actor, params));
  signedIn(endpoints.movePage, (actor, { input, params }) =>
    movePage(runtime, actor, params, input),
  );
  signedIn(endpoints.savePage, (actor, { input, params }) =>
    savePage(runtime, actor, params, input),
  );
  signedIn(endpoints.setPageAccess, (actor, { input, params }) =>
    setPageAccess(runtime, actor, params, input),
  );
  signedIn(endpoints.trashPage, (actor, { params }) => trashPage(runtime, actor, params));
  signedIn(endpoints.restorePage, (actor, { params }) => restorePage(runtime, actor, params));
  signedIn(endpoints.trash, (actor, { params }) => listTrash(runtime, actor, params.workspaceId));
  signedIn(endpoints.pageRevisions, (actor, { params }) => listRevisions(runtime, actor, params));
  signedIn(endpoints.pageRevision, (actor, { params }) =>
    readRevision(runtime, actor, params, Number(params.revision)),
  );
  signedIn(endpoints.restoreRevision, (actor, { input, params }) =>
    restoreRevision(runtime, actor, params, Number(params.revision), input.baseRevision),
  );
  signedIn(endpoints.completeText, (actor, { input, params, signal }) =>
    complete(runtime, actor, { ...params, signal: AbortSignal.any([closing, signal]) }, input),
  );
  signedIn(endpoints.rewriteText, (actor, { input, params, signal }) =>
    rewrite(runtime, actor, { ...params, signal: AbortSignal.any([closing, signal]) }, input),
  );
  signedIn(endpoints.search, (actor, { input, params }) =>
    search(runtime, actor, params.workspaceId, input.query),
  );

  signedIn(endpoints.agents, (actor, { params }) => listAgents(runtime, actor, params.workspaceId));
  signedIn(endpoints.createAgent, (actor, { input, params }) =>
    createAgent(runtime, actor, params, input),
  );
  signedIn(endpoints.agent, (actor, { params }) => readAgent(runtime, actor, params));
  signedIn(endpoints.agentChanges, (actor, { params }) => readAgentChanges(runtime, actor, params));
  signedIn(endpoints.saveAgent, (actor, { input, params }) =>
    saveAgent(runtime, actor, params, input),
  );
  signedIn(endpoints.deleteAgent, (actor, { params }) => deleteAgent(runtime, actor, params));
  signedIn(endpoints.agentVersions, (actor, { params }) =>
    listAgentVersions(runtime, actor, params),
  );
  signedIn(endpoints.restoreAgent, (actor, { input, params }) =>
    restoreAgent(runtime, actor, params, Number(params.number), input.base),
  );
  signedIn(endpoints.shareAgent, (actor, { input, params }) =>
    shareAgent(runtime, actor, params, input.userIds),
  );
  signedIn(endpoints.stopSharingAgent, (actor, { params }) =>
    stopSharingAgent(runtime, actor, params, params.userId),
  );
  signedIn(endpoints.agentRoutines, (actor, { params }) =>
    listAgentRoutines(runtime, actor, params),
  );
  signedIn(endpoints.routines, (actor, { params }) => listRoutines(runtime, actor, params));
  signedIn(endpoints.trashedRoutines, (actor, { params }) =>
    listTrashedRoutines(runtime, actor, params),
  );
  signedIn(endpoints.routineHistory, (actor, { input, params }) =>
    readHistory(runtime, actor, params, input),
  );
  signedIn(endpoints.routine, (actor, { params }) => readRoutine(runtime, actor, params));
  signedIn(endpoints.changeRoutine, (actor, { input, params }) =>
    changeRoutine(runtime, actor, params, input.change),
  );
  signedIn(endpoints.startRoutine, (actor, { input, params }) =>
    startRoutine(runtime, actor, params, input.runId),
  );
  signedIn(endpoints.trashRoutine, (actor, { params }) => trashRoutine(runtime, actor, params));
  signedIn(endpoints.restoreRoutine, (actor, { params }) => restoreRoutine(runtime, actor, params));
  signedIn(endpoints.readRoutineNews, (actor, { input, params }) =>
    markRoutineRead(runtime, actor, params, input),
  );
  open(endpoints.health, healthOf(runtime.database));
  signedIn(endpoints.setAgentRoles, (actor, { input, params }) =>
    setAgentRoles(runtime, actor, params, input),
  );
  signedIn(endpoints.agentTools, (actor, { params }) => listTools(runtime, actor, params));
  signedIn(endpoints.setAgentTool, (actor, { input, params }) =>
    setTool(runtime, actor, params, input),
  );
  signedIn(endpoints.setLearns, (actor, { input, params }) =>
    setLearns(runtime, actor, params, input.learns),
  );
  signedIn(endpoints.updateAgent, (actor, { input, params }) =>
    updateAgent(runtime, actor, params, input.version),
  );
  signedIn(endpoints.note, (actor, { params }) => readNote(runtime, actor, params));
  signedIn(endpoints.saveNote, (actor, { input, params }) =>
    saveNote(runtime, actor, params, input),
  );

  signedIn(endpoints.skills, (actor, { params }) =>
    listAllSkills(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.createSkill, (actor, { input, params }) =>
    createSkill(runtime, actor, params, input),
  );
  signedIn(endpoints.skill, (actor, { params }) => readSkill(runtime, actor, params));
  signedIn(endpoints.saveSkill, (actor, { input, params }) =>
    saveSkill(runtime, actor, params, input),
  );
  signedIn(endpoints.archiveSkill, (actor, { params }) => archiveSkill(runtime, actor, params));
  signedIn(endpoints.unarchiveSkill, (actor, { params }) => unarchiveSkill(runtime, actor, params));
  signedIn(endpoints.skillVersions, (actor, { params }) =>
    listSkillVersions(runtime, actor, params),
  );
  signedIn(endpoints.skillVersion, (actor, { params }) =>
    readSkillVersion(runtime, actor, params, Number(params.number)),
  );
  signedIn(endpoints.skillFile, (actor, { input, params }) =>
    readSkillFile(runtime, actor, params, Number(params.number), input.path),
  );
  signedIn(endpoints.skillZip, (actor, { params }) =>
    zipSkill(runtime, actor, params, Number(params.number)),
  );
  signedIn(endpoints.restoreSkill, (actor, { input, params }) =>
    restoreSkill(runtime, actor, params, Number(params.number), input.base),
  );
  signedIn(endpoints.copySkill, (actor, { input, params }) =>
    copySkill(runtime, actor, params, input),
  );
  signedIn(endpoints.makeTeamSkill, (actor, { params }) => makeTeamSkill(runtime, actor, params));
  signedIn(endpoints.setSkillForAll, (actor, { input, params }) =>
    setSkillForAll(runtime, actor, params, input.forAll),
  );
  signedIn(endpoints.switchSkill, (actor, { input, params }) =>
    switchSkillOf(runtime, actor, params, input.isOn),
  );
  signedIn(endpoints.checkSkill, (actor, { input, params }) =>
    checkSkill(runtime, actor, params, input.isAsked),
  );
  signedIn(endpoints.skillUpdate, (actor, { input, params }) =>
    readSkillUpdate(runtime, actor, params, input),
  );
  signedIn(endpoints.applySkillUpdate, (actor, { input, params }) =>
    applySkillUpdate(runtime, actor, params, input),
  );
  signedIn(endpoints.previewSkills, (actor, { input, params }) =>
    previewSkills(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.installSkills, (actor, { input, params }) =>
    installSkills(runtime, actor, params.workspaceId, input),
  );

  signedIn(endpoints.conversations, (actor, { input, params }) =>
    listThreads(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.thread, (actor, { params }) => readThread(runtime, actor, params));
  signedIn(endpoints.threadPeople, (actor, { params }) => listThreadPeople(runtime, actor, params));
  signedIn(endpoints.organize, (actor, { input, params }) =>
    organizeThread(runtime, actor, params, input),
  );
  signedIn(endpoints.inbox, (actor, { params }) => readInbox(runtime, actor, params.workspaceId));
  signedIn(endpoints.readThread, (actor, { input, params }) =>
    markRead(runtime, actor, params, input),
  );
  signedIn(endpoints.request, (actor, { params }) => readRequest(runtime, actor, params));
  signedIn(endpoints.modelChoices, (actor, { params }) =>
    listChoices(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.mentions, (actor, { params }) => listMentions(runtime, actor, params));
  signedIn(endpoints.ask, (actor, { input, params }) => ask(runtime, actor, params, input));
  signedIn(endpoints.conversation, (actor, { params }) => readConversation(runtime, actor, params));
  signedIn(endpoints.stepResults, (actor, { params }) =>
    readStepResults(runtime, actor, params, Number(params.position)),
  );
  signedIn(endpoints.say, (actor, { input, params }) => say(runtime, actor, params, input));
  signedIn(endpoints.sharePreview, (actor, { input, params }) =>
    previewShare(runtime, actor, params, input),
  );
  signedIn(endpoints.share, (actor, { input, params }) =>
    shareThread(runtime, actor, params, input),
  );
  signedIn(endpoints.requestContent, (actor, { params }) =>
    readRequestContent(runtime, actor, params),
  );
  signedIn(endpoints.decide, (actor, { input, params }) => decide(runtime, actor, params, input));
  signedIn(endpoints.allowInRoutine, (actor, { params }) => allowInRoutine(runtime, actor, params));
  signedIn(endpoints.askAgain, (actor, { params }) => askAgain(runtime, actor, params));
  signedIn(endpoints.stopTask, (actor, { params }) => stopTask(runtime, actor, params));
  signedIn(endpoints.continueTask, (actor, { params }) => continueTask(runtime, actor, params));
  signedIn(endpoints.undoLesson, (actor, { params }) =>
    undoLesson(runtime, actor, params, Number(params.position)),
  );
  signedIn(endpoints.stopRun, (actor, { input, params }) => stopRun(runtime, actor, params, input));
  signedIn(endpoints.continueOnCompany, (actor, { input, params }) =>
    continueOnCompany(runtime, actor, params, input),
  );
  signedIn(endpoints.command, (actor, { params }) => readCommand(runtime, actor, params));
  signedIn(endpoints.stopCommand, (actor, { params }) => stopCommand(runtime, actor, params));
  signedIn(endpoints.desktop, (actor, { params }) => desktopFor(runtime, actor, params, "look"));
  signedIn(endpoints.takeOver, (actor, { params }) => desktopFor(runtime, actor, params, "take"));
  signedIn(endpoints.handBack, (actor, { params }) => desktopFor(runtime, actor, params, "give"));
  signedIn(endpoints.startRecording, (actor, { params }) => startRecording(runtime, actor, params));
  signedIn(endpoints.finishRecording, (actor, { params }) =>
    finishRecording(runtime, actor, params),
  );
  signedIn(endpoints.cancelRecording, (actor, { params }) =>
    cancelRecording(runtime, actor, params),
  );
  signedIn(endpoints.recordings, (actor, { params }) => listRecordings(runtime, actor, params));
  signedIn(endpoints.recording, (actor, { params }) => readRecording(runtime, actor, params));
  signedIn(endpoints.answerDraft, (actor, { input, params }) =>
    answerDraft(runtime, actor, params, input),
  );
  signedIn(endpoints.retryDraft, (actor, { params }) => retryDraft(runtime, actor, params));
  signedIn(endpoints.saveDraft, (actor, { input, params }) =>
    saveDraft(runtime, actor, params, input),
  );
  signedIn(endpoints.discardRecording, (actor, { params }) =>
    discardRecording(runtime, actor, params),
  );
  const { screen } = endpoints;
  app.get(screen.path, authenticate, async (c, next) => {
    if (c.req.header("origin") !== runtime.baseUrl) {
      throw new Problem("forbidden");
    }
    const { params } = await readCall<typeof screen.path, z.ZodNull>(c, screen.input);
    const actor = c.get("actor");
    const address = await screenFor(runtime, actor, params);
    if (!address) {
      throw new Problem("server_unavailable");
    }
    return upgradeWebSocket(() => ({
      onOpen: (_, socket) => {
        const client = z.instanceof(WebSocket).parse(socket.raw);
        relay(runtime, actor, params, address, client, () => isSignedIn(c), closing);
      },
    }))(c, next);
  });
  signedIn(endpoints.computer, (actor, { params }) => readComputer(runtime, actor, params));
  signedIn(endpoints.wakeComputer, (actor, { params }) => wakeComputer(runtime, actor, params));
  signedIn(endpoints.resetComputer, (actor, { params }) => resetComputer(runtime, actor, params));

  const { uploadFile: upload, downloadFile: download } = endpoints;
  app.on(upload.method, upload.path, authenticate, async (c) => {
    const { params } = await readCall<typeof upload.path, z.ZodNull>(c, upload.input);
    const name = decodeName(c.req.header(FILE_NAME_HEADER));
    const content = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await uploadFile(runtime, c.get("actor"), params, { name, content }));
  });
  app.on(download.method, download.path, authenticate, async (c) => {
    const { params } = await readCall<typeof download.path, z.ZodNull>(c, download.input);
    const { disposition, content } = await downloadFile(runtime, c.get("actor"), params);
    // A file can hold a page with scripts. No browser shows this as one, whatever is in it.
    return c.body(content, 200, {
      "content-type": "application/octet-stream",
      "content-disposition": disposition,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "cache-control": "private, no-store",
    });
  });

  const { conversationStream } = endpoints;
  app.on(conversationStream.method, conversationStream.path, authenticate, async (c) => {
    const { params } = await readCall<typeof conversationStream.path, z.ZodNull>(
      c,
      conversationStream.input,
    );
    const gone = new AbortController();
    const updates = followConversation(runtime, c.get("actor"), params, {
      after: Number(countingNumber.safeParse(c.req.header("last-event-id")).data ?? 0),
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
  });

  signedIn(endpoints.modelSettings, (actor, { params }) =>
    listModels(runtime, actor, params.workspaceId),
  );
  signedIn(endpoints.saveConnection, (actor, { input, params }) =>
    saveConnection(runtime, actor, params, input),
  );
  signedIn(endpoints.removeConnection, (actor, { params }) =>
    removeConnection(runtime, actor, params),
  );
  signedIn(endpoints.offeredModels, (actor, { params }) => listOffered(runtime, actor, params));
  signedIn(endpoints.addModel, (actor, { input, params }) =>
    addModel(runtime, actor, params, input.name),
  );
  signedIn(endpoints.removeModel, (actor, { input, params }) =>
    removeModel(runtime, actor, params, input.name),
  );
  signedIn(endpoints.setDefaultModel, (actor, { input, params }) =>
    pickDefaultModel(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.setBudget, (actor, { input, params }) =>
    setBudget(runtime, actor, params, input.budget),
  );

  app.use(
    endpoints.requestDevice.path,
    rateLimiter<AppEnv>({
      windowMs: DEVICE_REQUEST_MINUTES * 60 * 1000,
      limit: 10,
      keyGenerator: clientAddress,
      skip: () => !rateLimit,
      handler: () => {
        throw new Problem("too_many_requests");
      },
    }),
  );
  open(endpoints.requestDevice, ({ input }) => requestDevice(runtime, input));
  signedIn(endpoints.deviceRequest, (_, { params }) =>
    readDeviceRequest(runtime, params.requestId),
  );
  signedIn(endpoints.refuseDevice, (_, { params }) => refuseDevice(runtime, params.requestId));
  signedIn(endpoints.allowDevice, (actor, { input, params }) =>
    allowDevice(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.devices, (actor, { params }) =>
    listDevices(runtime, actor, params.workspaceId, runner.version),
  );
  signedIn(endpoints.refreshDevice, (actor, { params }) => refreshDevice(runtime, actor, params));
  signedIn(endpoints.disconnectDevice, (actor, { params }) =>
    disconnectDevice(runtime, actor, params),
  );
  app.get(endpoints.deviceState.path, async (c) =>
    c.json(await readDeviceState(runtime, deviceKey(c))),
  );
  app.get(endpoints.deviceConnection.path, async (c, next) => {
    const device = await deviceOf(runtime, deviceKey(c));
    if (!device) {
      c.header(DEVICE_HEADER, "gone");
      throw new Problem("unauthenticated");
    }
    if (c.req.header(RUNNER_VERSION_HEADER) !== runner.version) {
      return c.body(null, 426, { [RUNNER_VERSION_HEADER]: runner.version });
    }
    return upgradeWebSocket(() => ({
      onOpen: (_, socket) => {
        void sockets.hold(device, z.instanceof(WebSocket).parse(socket.raw));
      },
    }))(c, next);
  });
  // Whatever version someone asks for, there is only the current one.
  app.get(`${RUNNER_PATH}/:file`, (c) =>
    c.body(c.req.param("file").endsWith(".tgz") ? runner.package : runner.program, 200, {
      "content-type": "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    }),
  );

  open(endpoints.previewInvitation, ({ input }) => previewInvitation(runtime, input));
  open(endpoints.signUpInvited, ({ input }) => signUpInvited(runtime, input));
  signedIn(endpoints.acceptInvitation, (actor, { input }) =>
    acceptInvitation(runtime, actor, input),
  );
}

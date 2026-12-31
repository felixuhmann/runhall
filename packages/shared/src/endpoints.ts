import { z } from "zod";
import {
  installation,
  inviteeInput,
  joinInput,
  joinPreview,
  me,
  timeZoneInput,
  signUpPolicy,
} from "./accounts/account.ts";
import {
  setLearnsInput,
  agent,
  agentChange,
  agentSummary,
  agentVersion,
  createAgentInput,
  setAgentRolesInput,
  mentions,
  restoreAgentInput,
  saveAgentInput,
  shareAgentInput,
  updateAgentInput,
} from "./agents/agent.ts";
import { personNote, saveNoteInput } from "./agents/note.ts";
import { agentTool, setAgentToolInput } from "./agents/tool-rule.ts";
import { computer, desktop } from "./computers/computer.ts";
import {
  accountAction,
  serverInput,
  setToolsInput,
  toolSignInInput,
  signInResult,
  mcpServer,
} from "./connections/connection.ts";
import {
  changeCompanyInput,
  changeContactInput,
  company,
  companySummary,
  contact,
  contactSummary,
  createCompanyInput,
  createContactInput,
  trashedCustomer,
} from "./customers/customer.ts";
import { mergeInput, mergePreview } from "./customers/merge.ts";
import { closeDealInput, startRenewalInput } from "./deals/closing.ts";
import { changeDealInput, changeSalesSettingsInput, createDealInput, deal } from "./deals/deal.ts";
import { dealList } from "./deals/filter.ts";
import { devices } from "./devices/device.ts";
import {
  allowDeviceInput,
  deviceRequestInput,
  deviceRequestMade,
  deviceRequestPreview,
  deviceState,
} from "./devices/pairing.ts";
import { threadFile } from "./files/file.ts";
import { inbox, inboxRequest } from "./inbox/inbox.ts";
import { createCommentInput, editCommentInput } from "./issues/comment.ts";
import { issueList, issuesInput } from "./issues/filter.ts";
import {
  changeIssueInput,
  createIssueInput,
  followInput,
  issue,
  readIssueInput,
  saveIssueTextInput,
  trashedIssue,
} from "./issues/issue.ts";
import { createLabelInput, renameLabelInput } from "./issues/label.ts";
import {
  answerDraftInput,
  recording,
  recordingSummary,
  saveDraftInput,
} from "./learning/recording.ts";
import { budget } from "./models/budget.ts";
import {
  connectionResult,
  modelInput,
  offeredModel,
  pickedModel,
  modelChoices,
  modelConnection,
  modelSettings,
  saveConnectionInput,
} from "./models/model.ts";
import { planUsage, planUsageInput } from "./models/plan-usage.ts";
import {
  ownUsage,
  ownUsageInput,
  spending,
  spendingInput,
  personBudget,
} from "./models/spending.ts";
import { label } from "./names.ts";
import {
  completeInput,
  createPageInput,
  movePageInput,
  page,
  pageListItem,
  pageRevision,
  pageRevisionSummary,
  restoreRevisionInput,
  rewriteInput,
  savePageInput,
  setPageAccessInput,
  trashedPage,
  writtenText,
} from "./pages/page.ts";
import { instant } from "./primitives.ts";
import {
  changeObjectiveInput,
  changeProjectInput,
  createObjectiveInput,
  createProjectInput,
  objective,
  objectiveSummary,
  postUpdateInput,
  project,
  projectSummary,
  trashedProject,
  workUpdate,
} from "./projects/project.ts";
import {
  changeRoutineInput,
  routine,
  routineSummary,
  startRoutineInput,
} from "./routines/routine.ts";
import {
  changeActivityInput,
  followSalesInput,
  logActivityInput,
  loggedActivity,
  readSalesInput,
} from "./sales-activity/activity.ts";
import { fieldUse, salesField } from "./sales-fields/field.ts";
import {
  importInput,
  importPreview,
  previewImportInput,
  salesImport,
  salesImportDetail,
} from "./sales-import/import.ts";
import { searchResults, searchInput } from "./search/search.ts";
import { installSkillsInput, previewSkillsInput, skillPreview } from "./skills/install.ts";
import { plugin, removePluginInput } from "./skills/plugin.ts";
import {
  applySkillUpdateInput,
  checkSkillInput,
  copySkillInput,
  createSkillInput,
  restoreSkillInput,
  saveSkillInput,
  setSkillForAllInput,
  skill,
  skillFileInput,
  skillFileText,
  skillSummary,
  skillUpdate,
  skillVersion,
  skillVersionSummary,
  skillZip,
  switchSkillInput,
} from "./skills/skill.ts";
import { commandNow } from "./threads/command.ts";
import {
  askInput,
  conversation,
  sayInput,
  stopInput,
  companyInput,
} from "./threads/conversation.ts";
import { decideInput, requestCard, requestContent } from "./threads/request.ts";
import { shareInput, sharePreview, sharePreviewInput } from "./threads/share.ts";
import { stepResults } from "./threads/step.ts";
import {
  conversationList,
  conversationsInput,
  organizeInput,
  readInput,
  thread,
  threadPeople,
} from "./threads/thread.ts";
import { createViewInput, renameViewInput, savedView, updateViewInput } from "./views/view.ts";
import {
  changeRoleInput,
  invitation,
  inviteInput,
  member,
  people,
  readRole,
  saveReadRoleInput,
} from "./workspaces/people.ts";
import {
  createWorkspaceInput,
  editWorkspaceInput,
  transferInput,
  workspace,
  workspaceSummary,
} from "./workspaces/workspace.ts";

interface Endpoint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: `/api/${string}`;
  input: z.ZodType;
  output: z.ZodType;
}

/** The names in a path, such as `pageId` in `/pages/:pageId`. */
export type PathParam<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParam<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;

const nothing = z.null();
const workspacePath = "/api/workspaces/:workspaceId";
const pagePath = `${workspacePath}/pages/:pageId` as const;
const issuePath = `${workspacePath}/issues/:number` as const;
const projectPath = `${workspacePath}/projects/:projectId` as const;
const objectivePath = `${workspacePath}/objectives/:objectiveId` as const;
const companyPath = `${workspacePath}/companies/:companyId` as const;
const contactPath = `${workspacePath}/contacts/:contactId` as const;
const dealPath = `${workspacePath}/deals/:dealId` as const;
const activityPath = `${workspacePath}/activity/:activityId` as const;
const importPath = `${workspacePath}/sales-imports/:importId` as const;
const labelPath = `${workspacePath}/labels/:labelId` as const;
const viewPath = `${workspacePath}/views/:viewId` as const;
const commentPath = `${issuePath}/comments/:commentId` as const;
const readRolePath = `${workspacePath}/roles/:roleId` as const;
const conversationPath = `${workspacePath}/conversations/:conversationId` as const;
const commandPath = `${conversationPath}/commands/:commandId` as const;
const takePath = `${conversationPath}/computer/recordings/:recordingId` as const;
const recordingPath = `${workspacePath}/recordings/:recordingId` as const;
const requestPath = `${workspacePath}/requests/:requestId` as const;
const agentPath = `${workspacePath}/agents/:agentId` as const;
const routinePath = `${workspacePath}/routines/:routineId` as const;
const skillPath = `${workspacePath}/skills/:skillId` as const;
const serverPath = `${workspacePath}/mcp-servers/:serverId` as const;
const computerPath = `${agentPath}/computer` as const;
const deviceRequestPath = "/api/device-requests/:requestId";
const filePath = `${workspacePath}/files/:fileId` as const;
const connectionPath = `${workspacePath}/models/:connectionId` as const;

/**
 * The browser API. The server registers these and the client calls them, so neither spells a path or
 * a payload twice. Every workspace request names its workspace in the path.
 */
export const endpoints = {
  /** Those for every agent, and those of one agent that the caller can use or edit. */
  mcpServers: {
    method: "GET",
    path: `${workspacePath}/mcp-servers`,
    input: nothing,
    output: z.array(mcpServer),
  },
  /**
   * Owners and admins add one for every agent. Whoever can edit an agent adds one for it. The same
   * people remove it.
   */
  addServer: { method: "PUT", path: serverPath, input: serverInput, output: nothing },
  removeServer: {
    method: "DELETE",
    path: serverPath,
    input: nothing,
    output: nothing,
  },
  /** Those for everyone, the caller’s own and those of agents they can use, by name. */
  plugins: {
    method: "GET",
    path: `${workspacePath}/plugins`,
    input: nothing,
    output: z.array(plugin),
  },
  /**
   * Archives its skills and removes its servers with all their accounts. Answers `changed_elsewhere`
   * when these are not the parts that the person saw, and `forbidden` when it has a server that the
   * caller may not remove, or belongs to an agent that they cannot edit.
   */
  removePlugin: {
    method: "DELETE",
    path: `${workspacePath}/plugins/:pluginId`,
    input: removePluginInput,
    output: nothing,
  },
  connectAccount: {
    method: "POST",
    path: `${serverPath}/connections`,
    input: toolSignInInput,
    output: signInResult,
  },
  changeAccount: {
    method: "PATCH",
    path: `${serverPath}/connections`,
    input: accountAction,
    output: nothing,
  },
  skillServers: {
    method: "GET",
    path: `${agentPath}/skill-servers`,
    input: nothing,
    output: z.array(z.object({ name: z.string(), state: z.enum(["ready", "choose", "connect"]) })),
  },
  agentServers: {
    method: "GET",
    path: `${agentPath}/servers`,
    input: nothing,
    output: z.array(mcpServer),
  },
  setAgentTools: { method: "PUT", path: `${agentPath}/tools`, input: setToolsInput, output: agent },
  /** Those that the caller sees, by name. */
  agentRoutines: {
    method: "GET",
    path: `${agentPath}/routines`,
    input: nothing,
    output: z.array(routineSummary),
  },
  routine: { method: "GET", path: routinePath, input: nothing, output: routine },
  /**
   * What is as asked for already stays as it is. Answers `nothing_left` to resume one that has no run or
   * no time left. Stopping it ends its runs like deleting it.
   */
  changeRoutine: { method: "PATCH", path: routinePath, input: changeRoutineInput, output: routine },
  /**
   * Its times stay the same. Answers `already_running` while an earlier run works, or while other work
   * goes on in the thread where it answers.
   */
  startRoutine: {
    method: "POST",
    path: `${routinePath}/runs`,
    input: startRoutineInput,
    output: routine,
  },
  /** Ends a run that works. The threads of its runs stay. */
  deleteRoutine: { method: "DELETE", path: routinePath, input: nothing, output: nothing },
  /** The caller saw what the inbox says about it up to then. */
  readRoutineNews: {
    method: "POST",
    path: `${routinePath}/read`,
    input: readInput,
    output: nothing,
  },
  /** For whoever watches the installation. A worker looks at the clock every ten seconds. */
  health: {
    method: "GET",
    path: "/api/health",
    input: nothing,
    output: z.object({ clockAt: instant.nullable() }),
  },
  me: { method: "GET", path: "/api/me", input: nothing, output: me },
  /** Every browser says where it is, so that agents know what time it is for the person. */
  setTimeZone: {
    method: "PUT",
    path: "/api/me/time-zone",
    input: timeZoneInput,
    output: nothing,
  },

  /** Works signed out. */
  signUpPolicy: { method: "GET", path: "/api/sign-ups", input: nothing, output: signUpPolicy },
  editInstallation: {
    method: "PATCH",
    path: "/api/installation",
    input: installation,
    output: installation,
  },

  /**
   * The client picks the ID, so repeating the request returns the same workspace. Repeating it with
   * other values answers `already_created`.
   */
  createWorkspace: {
    method: "PUT",
    path: workspacePath,
    input: createWorkspaceInput,
    output: workspace,
  },
  workspace: { method: "GET", path: workspacePath, input: nothing, output: workspace },
  editWorkspace: {
    method: "PATCH",
    path: workspacePath,
    input: editWorkspaceInput,
    output: workspace,
  },
  /** Deletes everything in it for good. */
  deleteWorkspace: { method: "DELETE", path: workspacePath, input: nothing, output: nothing },
  transferOwnership: {
    method: "PUT",
    path: `${workspacePath}/owner`,
    input: transferInput,
    output: workspace,
  },

  people: {
    method: "GET",
    path: `${workspacePath}/people`,
    input: nothing,
    output: people,
  },
  changeRole: {
    method: "PATCH",
    path: `${workspacePath}/members/:userId`,
    input: changeRoleInput,
    output: member,
  },
  /** Removing yourself leaves the workspace. */
  removeMember: {
    method: "DELETE",
    path: `${workspacePath}/members/:userId`,
    input: nothing,
    output: nothing,
  },
  /** For the owner, admins and the person. */
  personBudget: {
    method: "GET",
    path: `${workspacePath}/members/:userId/budget`,
    input: nothing,
    output: personBudget,
  },
  /** Null means no limit. For the owner and admins, also about themselves. */
  setPersonBudget: {
    method: "PUT",
    path: `${workspacePath}/members/:userId/budget`,
    input: z.object({ budget: budget.nullable() }),
    output: personBudget,
  },
  /**
   * What everyone used in a month and in the last 12, for the owner and admins. `not_found` for a
   * person or role that is not there. A POST like every read with an input.
   */
  spending: {
    method: "POST",
    path: `${workspacePath}/spending`,
    input: spendingInput,
    output: spending,
  },
  /** The same about the caller alone. */
  ownUsage: {
    method: "POST",
    path: `${workspacePath}/usage`,
    input: ownUsageInput,
    output: ownUsage,
  },
  /** What the caller used of their own plans on their computers. No company pays for it. */
  planUsage: {
    method: "POST",
    path: `${workspacePath}/plan-usage`,
    input: planUsageInput,
    output: planUsage,
  },
  /** Emails the member a link to choose a new password. The caller never sees it. */
  sendPasswordReset: {
    method: "POST",
    path: `${workspacePath}/members/:userId/password-reset`,
    input: nothing,
    output: nothing,
  },
  /** Inviting an address again replaces its link, role and expiry. */
  invite: {
    method: "POST",
    path: `${workspacePath}/invitations`,
    input: inviteInput,
    output: invitation,
  },
  /** Replaces the link and expiry, and keeps the role the invitation has now. */
  resendInvitation: {
    method: "POST",
    path: `${workspacePath}/invitations/:invitationId/resend`,
    input: nothing,
    output: invitation,
  },
  revokeInvitation: {
    method: "DELETE",
    path: `${workspacePath}/invitations/:invitationId`,
    input: nothing,
    output: nothing,
  },

  /** The client picks the ID of a new role. Answers `role_exists` when another one has the name. */
  saveReadRole: {
    method: "PUT",
    path: readRolePath,
    input: saveReadRoleInput,
    output: readRole,
  },
  /**
   * Whoever read a page only through this role loses it. Answers `role_held` with the names of the
   * agents that read with it or are edited by it, and deletes nothing.
   */
  deleteReadRole: { method: "DELETE", path: readRolePath, input: nothing, output: nothing },

  /**
   * The short form of every issue, the newest first, or only of those that changed after `since`. An
   * issue can come again although nothing changed.
   */
  issues: {
    method: "POST",
    path: `${workspacePath}/issues/list`,
    input: issuesInput,
    output: issueList,
  },
  /**
   * A repeated request gives the issue as it is now. Answers `already_created` when it is in Trash,
   * and `invalid` when the assignee is no member or a label does not exist.
   */
  createIssue: {
    method: "POST",
    path: `${workspacePath}/issues`,
    input: createIssueInput,
    output: issue,
  },
  trashedIssues: {
    method: "GET",
    path: `${workspacePath}/issues/trash`,
    input: nothing,
    output: z.array(trashedIssue),
  },
  issue: { method: "GET", path: issuePath, input: nothing, output: issue },
  /** Title and text, with the answers of `savePage`. */
  saveIssueText: {
    method: "PUT",
    path: `${issuePath}/text`,
    input: saveIssueTextInput,
    output: issue,
  },
  /**
   * Answers `changed_elsewhere` when the property is no longer `from`. Choosing what already applies
   * changes nothing. Other properties do not matter. Answers `invalid` when the new assignee is no
   * member or the new label does not exist.
   */
  changeIssue: { method: "PATCH", path: issuePath, input: changeIssueInput, output: issue },
  /** Moves the issue to Trash. */
  trashIssue: { method: "DELETE", path: issuePath, input: nothing, output: nothing },
  restoreIssue: { method: "POST", path: `${issuePath}/restore`, input: nothing, output: issue },
  /**
   * A repeated request gives the issue as it is now, also once the comment was edited or deleted.
   * Answers `not_found` for a reply to a deleted comment, `invalid` for one to a reply or when it
   * names someone who is no member, and `already_created` when someone else used the ID.
   */
  createComment: {
    method: "POST",
    path: `${issuePath}/comments`,
    input: createCommentInput,
    output: issue,
  },
  /** Only for its author. It is no news for anybody. */
  editComment: { method: "PATCH", path: commentPath, input: editCommentInput, output: issue },
  /** Only for its author. Its replies stay. */
  deleteComment: { method: "DELETE", path: commentPath, input: nothing, output: issue },
  followIssue: { method: "PUT", path: `${issuePath}/following`, input: followInput, output: issue },
  /** Seeing it once clears the news on every device of the caller. */
  readIssueNews: {
    method: "POST",
    path: `${issuePath}/read`,
    input: readIssueInput,
    output: nothing,
  },

  /** By name. They are the same for issues and companies. */
  labels: {
    method: "GET",
    path: `${workspacePath}/labels`,
    input: nothing,
    output: z.array(label),
  },
  /** Gives the label that exists when the ID or the name is there already. */
  createLabel: {
    method: "POST",
    path: `${workspacePath}/labels`,
    input: createLabelInput,
    output: label,
  },
  /** Answers `label_exists` when another one has the name. */
  renameLabel: { method: "PATCH", path: labelPath, input: renameLabelInput, output: label },
  /** Takes it off every issue and every company. Nobody can undo that. */
  deleteLabel: { method: "DELETE", path: labelPath, input: nothing, output: nothing },

  /** Gives the view that exists when the ID is there already. */
  createView: {
    method: "POST",
    path: `${workspacePath}/views`,
    input: createViewInput,
    output: savedView,
  },
  /** The last name wins. */
  renameView: { method: "PATCH", path: viewPath, input: renameViewInput, output: savedView },
  /**
   * Answers `changed_elsewhere` when someone saved other settings since `revision`. Saving what
   * already applies changes nothing.
   */
  updateView: {
    method: "PUT",
    path: `${viewPath}/settings`,
    input: updateViewInput,
    output: savedView,
  },
  /** For everyone, and nobody can undo that. The issues or deals in it stay as they are. */
  deleteView: { method: "DELETE", path: viewPath, input: nothing, output: nothing },

  /** Without those in Trash, by name. */
  projects: {
    method: "GET",
    path: `${workspacePath}/projects`,
    input: nothing,
    output: z.array(projectSummary),
  },
  /**
   * Also makes the page that is its home, which everyone can open. A repeated request gives the
   * project as it is now. Answers `already_created` when it is in Trash, and `invalid` when the lead
   * is no member.
   */
  createProject: {
    method: "POST",
    path: `${workspacePath}/projects`,
    input: createProjectInput,
    output: project,
  },
  /** Projects and objectives. */
  trashedProjects: {
    method: "GET",
    path: `${workspacePath}/projects/trash`,
    input: nothing,
    output: z.array(trashedProject),
  },
  project: { method: "GET", path: projectPath, input: nothing, output: project },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `invalid` when the new lead is no member, or when the caller
   * cannot open the page to link.
   */
  changeProject: { method: "PATCH", path: projectPath, input: changeProjectInput, output: project },
  /** Moves the project to Trash. Its issues and its pages stay. */
  trashProject: { method: "DELETE", path: projectPath, input: nothing, output: nothing },
  restoreProject: {
    method: "POST",
    path: `${projectPath}/restore`,
    input: nothing,
    output: project,
  },
  /** The newest first. */
  projectUpdates: {
    method: "GET",
    path: `${projectPath}/updates`,
    input: nothing,
    output: z.array(workUpdate),
  },
  /** Nobody can change or delete an update. The next one corrects it. */
  postProjectUpdate: {
    method: "POST",
    path: `${projectPath}/updates`,
    input: postUpdateInput,
    output: nothing,
  },

  /** The same as for projects. `leadId` is the owner. */
  objectives: {
    method: "GET",
    path: `${workspacePath}/objectives`,
    input: nothing,
    output: z.array(objectiveSummary),
  },
  createObjective: {
    method: "POST",
    path: `${workspacePath}/objectives`,
    input: createObjectiveInput,
    output: objective,
  },
  objective: { method: "GET", path: objectivePath, input: nothing, output: objective },
  /** Answers `invalid` when a project to add or remove is not there. */
  changeObjective: {
    method: "PATCH",
    path: objectivePath,
    input: changeObjectiveInput,
    output: objective,
  },
  /** Moves the objective to Trash. Its projects and its home stay. */
  trashObjective: { method: "DELETE", path: objectivePath, input: nothing, output: nothing },
  restoreObjective: {
    method: "POST",
    path: `${objectivePath}/restore`,
    input: nothing,
    output: objective,
  },
  objectiveUpdates: {
    method: "GET",
    path: `${objectivePath}/updates`,
    input: nothing,
    output: z.array(workUpdate),
  },
  postObjectiveUpdate: {
    method: "POST",
    path: `${objectivePath}/updates`,
    input: postUpdateInput,
    output: nothing,
  },

  /** Without those in Trash, by name. */
  companies: {
    method: "GET",
    path: `${workspacePath}/companies`,
    input: nothing,
    output: z.array(companySummary),
  },
  /**
   * A repeated request gives the company as it is now. Answers `already_known` with the company that
   * has the domain, also one in Trash, `already_created` when the ID is of one in Trash, and
   * `invalid` when the owner is no member or a label does not exist.
   */
  createCompany: {
    method: "POST",
    path: `${workspacePath}/companies`,
    input: createCompanyInput,
    output: company,
  },
  company: { method: "GET", path: companyPath, input: nothing, output: company },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `already_known` when another company has the domain of the new
   * website, and `invalid` when the owner, the main contact, the label or the page is not there.
   */
  changeCompany: { method: "PATCH", path: companyPath, input: changeCompanyInput, output: company },
  /** Moves the company to Trash, with its contacts and deals that are not there yet. */
  trashCompany: { method: "DELETE", path: companyPath, input: nothing, output: nothing },
  /** Brings back the contacts and deals that it took along, and no others. */
  restoreCompany: {
    method: "POST",
    path: `${companyPath}/restore`,
    input: nothing,
    output: company,
  },

  /**
   * What two companies become when `otherId` goes into this one. Answers `invalid` for one and the
   * same. The ID of one that was merged leads to the one that stayed, here and in `company`.
   */
  previewCompanyMerge: {
    method: "GET",
    path: `${companyPath}/merge/:otherId`,
    input: nothing,
    output: mergePreview,
  },
  /**
   * For good. Two that are one already stay as they are. Answers `changed_elsewhere` when a property
   * changed since the preview, and `invalid` when `take` has one that is not to choose.
   */
  mergeCompanies: {
    method: "POST",
    path: `${companyPath}/merge/:otherId`,
    input: mergeInput,
    output: company,
  },

  /** Without those in Trash, by name. */
  contacts: {
    method: "GET",
    path: `${workspacePath}/contacts`,
    input: nothing,
    output: z.array(contactSummary),
  },
  /**
   * A repeated request gives the contact as it is now. Instead of a new company it takes the one that
   * has the domain of the address. Answers `already_known` with the contact that has an address, or
   * with that company when it is in Trash. Otherwise it answers as `createCompany` does.
   */
  createContact: {
    method: "POST",
    path: `${workspacePath}/contacts`,
    input: createContactInput,
    output: contact,
  },
  contact: { method: "GET", path: contactPath, input: nothing, output: contact },
  /** The answers of `changeCompany`. `already_known` names the contact that has the address. */
  changeContact: { method: "PATCH", path: contactPath, input: changeContactInput, output: contact },
  /** Moves the contact to Trash. */
  trashContact: { method: "DELETE", path: contactPath, input: nothing, output: nothing },
  restoreContact: {
    method: "POST",
    path: `${contactPath}/restore`,
    input: nothing,
    output: contact,
  },
  /** As those of companies. */
  previewContactMerge: {
    method: "GET",
    path: `${contactPath}/merge/:otherId`,
    input: nothing,
    output: mergePreview,
  },
  mergeContacts: {
    method: "POST",
    path: `${contactPath}/merge/:otherId`,
    input: mergeInput,
    output: contact,
  },
  /** For good, also from the history of others, and whether it is in Trash or not. */
  deleteContact: { method: "DELETE", path: `${contactPath}/now`, input: nothing, output: nothing },

  deals: { method: "GET", path: `${workspacePath}/deals`, input: nothing, output: dealList },
  /**
   * A repeated request gives the deal as it is now. Answers `already_created` when the ID is of one in
   * Trash, and `invalid` when a company, stage, owner, contact or label that it names is not there.
   */
  createDeal: {
    method: "POST",
    path: `${workspacePath}/deals`,
    input: createDealInput,
    output: deal,
  },
  deal: { method: "GET", path: dealPath, input: nothing, output: deal },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `invalid` as `createDeal` does, `deal_closed` for the stage
   * of one that is won or lost, and `two_customers` when its project has another customer. Whoever becomes the main contact
   * also takes part.
   */
  changeDeal: { method: "PATCH", path: dealPath, input: changeDealInput, output: deal },
  /**
   * Wins, loses or reopens a deal. A repeated request gives the deal as it is now. Answers
   * `changed_elsewhere` when another request won or lost it before, `two_customers` when the project
   * has another customer, and `invalid` for a day to come and for a project or lead who is not there.
   */
  closeDeal: {
    method: "POST",
    path: `${dealPath}/closing`,
    input: closeDealInput,
    output: deal,
  },
  /**
   * Makes the deal that carries a won one on, or gives the one that does so already. Answers
   * `invalid` when it was not won or has no end.
   */
  startRenewal: {
    method: "POST",
    path: `${dealPath}/renewal`,
    input: startRenewalInput,
    output: deal,
  },
  /** Moves the deal to Trash. */
  trashDeal: { method: "DELETE", path: dealPath, input: nothing, output: nothing },
  /** Answers `company_in_trash` when its company has to come back first. */
  restoreDeal: { method: "POST", path: `${dealPath}/restore`, input: nothing, output: deal },
  /** Those of companies, contacts and deals, from the first to the last of each. */
  salesFields: {
    method: "GET",
    path: `${workspacePath}/sales-fields`,
    input: nothing,
    output: z.array(salesField),
  },
  /** How many lose their value when somebody deletes the field, or one of its choices. */
  fieldUses: {
    method: "GET",
    path: `${workspacePath}/sales-fields/:fieldId/uses`,
    input: nothing,
    output: z.array(fieldUse),
  },
  /**
   * For the owner and admins. Answers `stage_exists`, `field_exists` or `choice_exists` when another
   * one has the name, `stage_in_use` when a stage to delete has deals and none is named for them, and
   * `invalid` when it is the only one.
   */
  changeSalesSettings: {
    method: "PATCH",
    path: `${workspacePath}/sales-settings`,
    input: changeSalesSettingsInput,
    output: nothing,
  },

  /**
   * Writes a comment, or a call, meeting or email that took place, about a company or a deal. Gives
   * the first entry for a repeated request and for an email with a Message-ID that is there already.
   * Answers `not_found` when what it is about is gone or the comment it answers was deleted,
   * `already_created` when someone else used the ID, and `invalid` for a reply to a reply, a day to
   * come, a contact who is not there or a name of someone who is no member.
   */
  logActivity: {
    method: "POST",
    path: `${workspacePath}/activity`,
    input: logActivityInput,
    output: loggedActivity,
  },
  /** Only for its author. It is no news for anybody. */
  changeActivity: {
    method: "PATCH",
    path: activityPath,
    input: changeActivityInput,
    output: nothing,
  },
  /** Only for its author. Its replies stay. */
  deleteActivity: { method: "DELETE", path: activityPath, input: nothing, output: nothing },
  followSales: {
    method: "PUT",
    path: `${workspacePath}/activity/following`,
    input: followSalesInput,
    output: nothing,
  },
  /** Seeing it once clears the news on every device of the caller. */
  readSalesNews: {
    method: "POST",
    path: `${workspacePath}/activity/read`,
    input: readSalesInput,
    output: nothing,
  },

  /**
   * What an import would do, without doing it. Needs a file that the caller uploaded. Answers
   * `file_unreadable` with the reason, and `invalid` when a column cannot go where it should.
   */
  previewImport: {
    method: "POST",
    path: `${workspacePath}/sales-imports/preview`,
    input: previewImportInput,
    output: importPreview,
  },
  /**
   * Writes everything or nothing. One that is there gets only what it does not have. It is no news
   * for anybody. Gives the first import for a repeated request. Answers as `previewImport`, and
   * `forbidden` for new fields unless the caller is the owner or an admin.
   */
  importSales: {
    method: "POST",
    path: `${workspacePath}/sales-imports`,
    input: importInput,
    output: salesImportDetail,
  },
  /** Those of the last 30 days, the last one first. */
  salesImports: {
    method: "GET",
    path: `${workspacePath}/sales-imports`,
    input: nothing,
    output: z.array(salesImport),
  },
  salesImport: { method: "GET", path: importPath, input: nothing, output: salesImportDetail },
  /** Leaves what somebody changed since. Everyone in the workspace can do it, once. */
  undoImport: {
    method: "POST",
    path: `${importPath}/undo`,
    input: nothing,
    output: salesImportDetail,
  },

  /** Companies, contacts and deals, the last one first. */
  trashedCustomers: {
    method: "GET",
    path: `${workspacePath}/customers/trash`,
    input: nothing,
    output: z.array(trashedCustomer),
  },

  /** Every page the caller can read, without those in Trash. */
  pages: {
    method: "GET",
    path: `${workspacePath}/pages`,
    input: nothing,
    output: z.array(pageListItem),
  },
  createPage: {
    method: "POST",
    path: `${workspacePath}/pages`,
    input: createPageInput,
    output: page,
  },
  /** The home page has the ID of its workspace. */
  page: { method: "GET", path: pagePath, input: nothing, output: page },
  /**
   * Puts the page below another one or at the top level, behind the page `afterId` as the acting
   * person sees them. Who can read it stays the same. Answers `changed_elsewhere` when that page is
   * no longer there, and gives the list of pages otherwise.
   */
  movePage: {
    method: "PUT",
    path: `${pagePath}/place`,
    input: movePageInput,
    output: z.array(pageListItem),
  },
  /**
   * Answers `changed_elsewhere` when someone saved after `baseRevision`. Saving what the page
   * already says changes nothing.
   */
  savePage: { method: "PATCH", path: pagePath, input: savePageInput, output: page },
  /**
   * Answers `changed_elsewhere` when the access is no longer `base`. Choosing what already applies
   * changes nothing.
   */
  setPageAccess: {
    method: "PUT",
    path: `${pagePath}/access`,
    input: setPageAccessInput,
    output: page,
  },
  /** Moves the page to Trash. */
  trashPage: { method: "DELETE", path: pagePath, input: nothing, output: nothing },
  restorePage: { method: "POST", path: `${pagePath}/restore`, input: nothing, output: page },
  trash: {
    method: "GET",
    path: `${workspacePath}/trash`,
    input: nothing,
    output: z.array(trashedPage),
  },
  /** Newest first, so the first one is current. */
  pageRevisions: {
    method: "GET",
    path: `${pagePath}/revisions`,
    input: nothing,
    output: z.array(pageRevisionSummary),
  },
  pageRevision: {
    method: "GET",
    path: `${pagePath}/revisions/:revision`,
    input: nothing,
    output: pageRevision,
  },
  /** Saves a new revision that says what this one did. Refuses like `savePage`. */
  restoreRevision: {
    method: "POST",
    path: `${pagePath}/revisions/:revision/restore`,
    input: restoreRevisionInput,
    output: page,
  },
  /**
   * Suggests how the text goes on, with the default model. The text is empty when there is nothing
   * to suggest, no model or no budget left.
   */
  completeText: {
    method: "POST",
    path: `${pagePath}/complete`,
    input: completeInput,
    output: writtenText,
  },
  /**
   * Changes a passage as asked, with the default model, and saves nothing. Answers `no_model`,
   * `budget_used_up`, `weekly_budget_used_up` or `model_failed` when there is no new text.
   */
  rewriteText: {
    method: "POST",
    path: `${pagePath}/rewrite`,
    input: rewriteInput,
    output: writtenText,
  },
  /**
   * The pages and threads the caller can open that fit the words or the meaning of the query. A POST
   * keeps what people search for out of server logs.
   */
  search: {
    method: "POST",
    path: `${workspacePath}/search`,
    input: searchInput,
    output: searchResults,
  },

  /** Those the caller can use or edit, by name. */
  mentions: { method: "GET", path: `${agentPath}/mentions`, input: nothing, output: mentions },
  agents: {
    method: "GET",
    path: `${workspacePath}/agents`,
    input: nothing,
    output: z.array(agentSummary),
  },
  /**
   * The client picks the ID, so repeating the request returns the same agent. Repeating it with
   * other values answers `already_created`, and so does the ID of a deleted agent. Answers
   * `model_removed` when the model is gone.
   */
  createAgent: { method: "PUT", path: agentPath, input: createAgentInput, output: agent },
  agent: { method: "GET", path: agentPath, input: nothing, output: agent },
  /** The five pages it changed last, without those that the caller cannot open. */
  agentChanges: {
    method: "GET",
    path: `${agentPath}/changes`,
    input: nothing,
    output: z.array(agentChange),
  },
  /**
   * New instructions or another model make a new version. A new name or face applies to everyone at
   * once. Answers `changed_elsewhere` when someone saved after `base`. Saving what the agent already
   * is changes nothing.
   */
  saveAgent: { method: "PATCH", path: agentPath, input: saveAgentInput, output: agent },
  /** Its threads end and are deleted, everyone's. */
  deleteAgent: { method: "DELETE", path: agentPath, input: nothing, output: nothing },
  /** Newest first. */
  agentVersions: {
    method: "GET",
    path: `${agentPath}/versions`,
    input: nothing,
    output: z.array(agentVersion),
  },
  /** Adds a new version that says what this one did. Refuses like `saveAgent`. */
  restoreAgent: {
    method: "POST",
    path: `${agentPath}/versions/:number/restore`,
    input: restoreAgentInput,
    output: agent,
  },
  /** New teammates get the newest version. Those who have the agent keep theirs. */
  shareAgent: {
    method: "POST",
    path: `${agentPath}/shares`,
    input: shareAgentInput,
    output: agent,
  },
  /** Stops what the agent is doing for this teammate, and hides it and its threads from them. */
  stopSharingAgent: {
    method: "DELETE",
    path: `${agentPath}/shares/:userId`,
    input: nothing,
    output: agent,
  },
  /**
   * Replaces the roles a public agent reads with and those that may edit it. It applies at once,
   * also to runs under way. Answers `invalid` for a private agent or a role that does not exist,
   * and `changed_elsewhere` when the roles are no longer those of `base`.
   */
  setAgentRoles: {
    method: "PUT",
    path: `${agentPath}/roles`,
    input: setAgentRolesInput,
    output: agent,
  },
  /** The tools whose rule people can change. */
  agentTools: {
    method: "GET",
    path: `${agentPath}/tools`,
    input: nothing,
    output: z.array(agentTool),
  },
  /**
   * For whoever can edit the agent. It adds no version and applies from the next step. Answers
   * `invalid` for a tool or rule that is not a choice, and `changed_elsewhere` when the rule is no
   * longer `base`.
   */
  setAgentTool: {
    method: "PUT",
    path: `${agentPath}/tools/:tool`,
    input: setAgentToolInput,
    output: z.array(agentTool),
  },
  /** Whether it looks back on longer work. It applies at once, also to a look that is under way. */
  setLearns: { method: "PUT", path: `${agentPath}/learns`, input: setLearnsInput, output: agent },
  /** Moves the caller to this version, never back to an older one. Its creator always has the newest. */
  updateAgent: {
    method: "POST",
    path: `${agentPath}/update`,
    input: updateAgentInput,
    output: agent,
  },
  /**
   * What the agent knows about the caller, whom nobody else can ask about. Answers `not_found` for
   * an agent the caller cannot use.
   */
  note: { method: "GET", path: `${agentPath}/note`, input: nothing, output: personNote },
  /**
   * Answers `changed_elsewhere` when someone saved after `baseRevision`. Saving what the note
   * already says changes nothing. An empty text also deletes every earlier revision.
   */
  saveNote: { method: "PUT", path: `${agentPath}/note`, input: saveNoteInput, output: personNote },

  /** Team skills, the caller's own and those of agents they can use, with archived ones, by name. */
  skills: {
    method: "GET",
    path: `${workspacePath}/skills`,
    input: nothing,
    output: z.array(skillSummary),
  },
  /**
   * The client picks the ID, so repeating the request returns the same skill. A repeat that says
   * something else answers `already_created`. Answers `skill_exists` when one in use has the name,
   * which counts within one agent only for a skill of that agent, and `skill_refused` with what is
   * wrong. Whatever adds or changes a skill that someone added for one agent answers `forbidden` to
   * those who cannot edit it. What an agent learned itself, everyone who uses it can change.
   */
  createSkill: { method: "PUT", path: skillPath, input: createSkillInput, output: skill },
  skill: { method: "GET", path: skillPath, input: nothing, output: skill },
  /**
   * Adds a version with the whole folder. Runs under way keep theirs. Answers `changed_elsewhere`
   * when someone saved after `base`, `skill_pinned` for a skill from GitHub, and otherwise refuses
   * like `createSkill`. Saving what it already says changes nothing.
   */
  saveSkill: { method: "PATCH", path: skillPath, input: saveSkillInput, output: skill },
  /** Takes it out of every list and frees its name. Runs, agents and its history still name it. */
  archiveSkill: { method: "DELETE", path: skillPath, input: nothing, output: nothing },
  /** Brings an archived one back, where it was switched on too. Answers `skill_exists`. */
  unarchiveSkill: {
    method: "POST",
    path: `${skillPath}/unarchive`,
    input: nothing,
    output: skill,
  },
  /** Newest first. */
  skillVersions: {
    method: "GET",
    path: `${skillPath}/versions`,
    input: nothing,
    output: z.array(skillVersionSummary),
  },
  skillVersion: {
    method: "GET",
    path: `${skillPath}/versions/:number`,
    input: nothing,
    output: skillVersion,
  },
  /** The path travels in the body, because it can contain slashes. */
  skillFile: {
    method: "POST",
    path: `${skillPath}/versions/:number/file`,
    input: skillFileInput,
    output: skillFileText,
  },
  skillZip: {
    method: "GET",
    path: `${skillPath}/versions/:number/zip`,
    input: nothing,
    output: skillZip,
  },
  /** Adds a new version with the folder of this one. Refuses like `saveSkill`, also from GitHub. */
  restoreSkill: {
    method: "POST",
    path: `${skillPath}/versions/:number/restore`,
    input: restoreSkillInput,
    output: skill,
  },
  /**
   * A skill of its own that people can edit. Its first version names where it comes from. Repeats
   * and refuses like `createSkill`.
   */
  copySkill: {
    method: "POST",
    path: `${skillPath}/copy`,
    input: copySkillInput,
    output: skill,
  },
  /**
   * Shows a Mine skill or one of an agent to everyone, for good. It stays on for that agent, unless
   * it is archived. Answers `skill_exists`.
   */
  makeTeamSkill: { method: "POST", path: `${skillPath}/team`, input: nothing, output: skill },
  /** Answers `invalid` for all but team skills. */
  setSkillForAll: {
    method: "PUT",
    path: `${skillPath}/for-all`,
    input: setSkillForAllInput,
    output: skill,
  },
  /**
   * Saves a version of the agent with this skill switched on or off, whatever else changed in it.
   * Answers `skill_gone` for a Mine skill and a public agent, and for the own skill of an agent.
   */
  switchSkill: {
    method: "PUT",
    path: `${skillPath}/agents/:agentId`,
    input: switchSkillInput,
    output: skill,
  },
  /**
   * Looks at the source on GitHub for other contents, at most once an hour unless a person asks.
   * It changes nothing that agents use. Answers `skill_refused` when the source cannot be read.
   */
  checkSkill: { method: "POST", path: `${skillPath}/check`, input: checkSkillInput, output: skill },
  /** What applying that commit to that version changes. The answer to one input never changes. */
  skillUpdate: {
    method: "POST",
    path: `${skillPath}/update/changes`,
    input: applySkillUpdateInput,
    output: skillUpdate,
  },
  /** Installs exactly the commit that was shown, as a new version. Refuses like `saveSkill`. */
  applySkillUpdate: {
    method: "POST",
    path: `${skillPath}/update`,
    input: applySkillUpdateInput,
    output: skill,
  },
  /** Lists what is there, runs nothing and stores nothing. Answers `skill_refused`. */
  previewSkills: {
    method: "POST",
    path: `${workspacePath}/skill-sources/preview`,
    input: previewSkillsInput,
    output: skillPreview,
  },
  /**
   * Installs all chosen folders or none. From GitHub, it reads the commit of the preview again.
   * Repeats and refuses like `createSkill`, and answers `forbidden` for a server that the caller may
   * not add.
   */
  installSkills: {
    method: "POST",
    path: `${workspacePath}/skill-sources/install`,
    input: installSkillsInput,
    output: z.array(skillSummary),
  },

  /**
   * The caller's own and the shared ones, of one agent or of all, in one place, newest activity
   * first. The input holds where the page before ended.
   */
  conversations: {
    method: "POST",
    path: `${workspacePath}/conversations`,
    input: conversationsInput,
    output: conversationList,
  },
  /** One thread as the lists show it. */
  thread: { method: "GET", path: `${conversationPath}/thread`, input: nothing, output: thread },
  /**
   * Snoozing, settling, waking and Undo answer `changed_elsewhere` when the thread has moved on since
   * `base`, and renaming when it has another title by now. Asking for what already applies changes
   * nothing. Settling answers `still_working` while a run works, and `request_open` while a card waits for a
   * person. Both count tasks below. Assigning answers `invalid` in an
   * Only me thread, and `not_a_reader` for someone who cannot open the thread.
   */
  organize: {
    method: "POST",
    path: `${conversationPath}/organize`,
    input: organizeInput,
    output: thread,
  },
  /** The caller saw what happened in the thread up to then, so it is no news for them any more. */
  readThread: {
    method: "POST",
    path: `${conversationPath}/read`,
    input: readInput,
    output: nothing,
  },
  /**
   * What waits for the caller: open cards of threads they own or that name them, and news of threads
   * they own. A snoozed thread stays out until its time comes.
   */
  inbox: { method: "GET", path: `${workspacePath}/inbox`, input: nothing, output: inbox },
  /** Who can own the thread: everyone who can open it, by name. */
  threadPeople: {
    method: "GET",
    path: `${conversationPath}/people`,
    input: nothing,
    output: threadPeople,
  },
  /** For everyone in the workspace. */
  modelChoices: {
    method: "GET",
    path: `${workspacePath}/model-choices`,
    input: nothing,
    output: modelChoices,
  },
  /**
   * The client picks the ID, so repeating the request returns the same conversation. Repeating it
   * with another question, files or agent answers `already_created`. Answers `skill_gone` when a
   * skill it starts is archived or not for this agent, `file_gone` when a file was deleted before it
   * was sent, `invalid` for a shared thread with anything but a public agent, `model_removed` when
   * the one it names is gone or the agent has none, and `budget_used_up` when its provider has used
   * what the owner allows in a month.
   */
  ask: { method: "PUT", path: conversationPath, input: askInput, output: conversation },
  conversation: { method: "GET", path: conversationPath, input: nothing, output: conversation },
  desktop: { method: "GET", path: `${conversationPath}/computer`, input: nothing, output: desktop },
  /** Binary VNC over WebSocket. The API checks the thread and the session throughout. */
  screen: {
    method: "GET",
    path: `${conversationPath}/computer/screen`,
    input: nothing,
    output: nothing,
  },
  takeOver: {
    method: "PUT",
    path: `${conversationPath}/computer/driver`,
    input: nothing,
    output: desktop,
  },
  handBack: {
    method: "DELETE",
    path: `${conversationPath}/computer/driver`,
    input: nothing,
    output: desktop,
  },
  /**
   * Takes the screen over and records what the caller does in the browser. Without a recording in the
   * answer, someone else has the screen. Answers `already_recording` while another one runs.
   */
  startRecording: { method: "PUT", path: takePath, input: nothing, output: desktop },
  /**
   * Hands the screen back, keeps the recording for a day and has a draft written. Answers `nothing_recorded` when the
   * caller did nothing, and `recording_gone` when the computer has forgotten it.
   */
  finishRecording: { method: "POST", path: takePath, input: nothing, output: recording },
  /** Deletes it and hands the screen back. */
  cancelRecording: { method: "DELETE", path: takePath, input: nothing, output: desktop },
  /** Those that the caller made in this thread, the newest first. */
  recordings: {
    method: "GET",
    path: `${conversationPath}/recordings`,
    input: nothing,
    output: z.array(recordingSummary),
  },
  recording: { method: "GET", path: recordingPath, input: nothing, output: recording },
  /** Has the draft written once more with the answer, or finishes it as it is without one. */
  answerDraft: {
    method: "POST",
    path: `${recordingPath}/answer`,
    input: answerDraftInput,
    output: recording,
  },
  /** Asks the model again after it gave no draft. */
  retryDraft: {
    method: "POST",
    path: `${recordingPath}/draft`,
    input: nothing,
    output: recording,
  },
  /** Adds the skill, as its person corrected it, and deletes the recording. */
  saveDraft: {
    method: "POST",
    path: `${recordingPath}/skill`,
    input: saveDraftInput,
    output: skill,
  },
  discardRecording: { method: "DELETE", path: recordingPath, input: nothing, output: nothing },
  /** What a finished step looked at, as it was then. */
  stepResults: {
    method: "GET",
    path: `${conversationPath}/steps/:position`,
    input: nothing,
    output: stepResults,
  },
  /**
   * Server-sent events. Each holds this output with only the events that are new, and with the
   * earlier runs only when a run has begun or ended. Its ID is the position of the last event.
   * `Last-Event-ID` resumes after that position. The stream of a shared thread goes on while nothing
   * runs, because someone else can write. Every stream ends with the session or the caller's access,
   * and others once neither a run nor a card is open.
   */
  conversationStream: {
    method: "GET",
    path: `${conversationPath}/stream`,
    input: nothing,
    output: conversation,
  },
  /**
   * Adds to a run that is under way, continues one that is paused, and asks a follow-up when the
   * last one has ended. In a shared thread, text that begins with @ and the name of someone in the
   * workspace is for them. It starts and continues nothing, and the agent reads it with the next
   * message. Repeating the request does it once. Repeating it with another text or files answers
   * `already_created`, and a file that is gone answers `file_gone`. Continuing and following up
   * refuse like `ask`, and with `model_removed` as long as the thread has no model. Answers
   * `skill_gone` like `ask`. A model other than the thread's answers `changed_elsewhere`, unless the
   * thread is paused for its model, as `mayChangeModel` says. Then it goes on with that one. A thread
   * that went on without its device can also take one with a later message.
   */
  say: {
    method: "POST",
    path: `${conversationPath}/messages`,
    input: sayInput,
    output: conversation,
  },
  /**
   * What an Only me thread would show the people who can use this public agent. Answers `not_finished`
   * unless its work is complete or stopped, with no task, card or call left open.
   */
  sharePreview: {
    method: "POST",
    path: `${conversationPath}/share/preview`,
    input: sharePreviewInput,
    output: sharePreview,
  },
  /**
   * Copies the messages of an Only me thread into a new Shared one, which starts no work. Repeating
   * the request returns the same thread, and another request with its `id` answers
   * `already_created`. Refuses like the preview, and with `changed_elsewhere` once that would look
   * different.
   */
  share: {
    method: "POST",
    path: `${conversationPath}/share`,
    input: shareInput,
    output: conversation,
  },
  /** One card as the inbox shows it, also once it is decided. */
  request: { method: "GET", path: `${requestPath}/card`, input: nothing, output: inboxRequest },
  /** What a card asks or wants to do. It never changes. */
  requestContent: {
    method: "GET",
    path: requestPath,
    input: nothing,
    output: requestContent,
  },
  /**
   * The first decision counts. Everyone after it gets the card as it was decided, also whoever sends
   * the same decision again. Whoever sees the card decides, in the thread whose agent asked or in one
   * that it works for. Answers `invalid` when the decision does not fit the card, and
   * `forbidden` for Always from someone who cannot use the agent.
   */
  decide: { method: "POST", path: requestPath, input: decideInput, output: requestCard },
  /**
   * Allows the tool of a card that expired for the routine that asked, from its next run on. What the
   * card shows does not happen. `askAgain` takes it back.
   */
  allowInRoutine: {
    method: "POST",
    path: `${requestPath}/allow-in-routine`,
    input: nothing,
    output: requestCard,
  },
  /** Takes back what someone allowed on this card beyond its one call, and nothing else. */
  askAgain: {
    method: "POST",
    path: `${requestPath}/ask-again`,
    input: nothing,
    output: requestCard,
  },
  stopTask: {
    method: "POST",
    path: `${conversationPath}/tasks/:taskId/stop`,
    input: nothing,
    output: conversation,
  },
  /**
   * Continues what waits for a person in the task or below it, as Continue does in a thread, also
   * for someone who cannot open the thread that is paused. Answers with the thread that handed the
   * task over. When it refuses, `blocked` is the thread that can go on with another model.
   */
  continueTask: {
    method: "POST",
    path: `${conversationPath}/tasks/:taskId/continue`,
    input: nothing,
    output: conversation,
  },
  /**
   * Takes back what an agent learned at this position. The text before it comes back as a new
   * version, and a skill that came with it is archived. Answers `changed_elsewhere` when someone
   * changed it since, and changes nothing then. Repeating it does nothing.
   */
  undoLesson: {
    method: "POST",
    path: `${conversationPath}/events/:position/undo`,
    input: nothing,
    output: conversation,
  },
  /** Stops the named run and its open tasks, also when the run itself has ended. */
  stopRun: {
    method: "POST",
    path: `${conversationPath}/stop`,
    input: stopInput,
    output: conversation,
  },
  /**
   * Ends a run that waits for the device of the thread, or paused there, and begins a new one on a model
   * of the workspace, in the same Only me thread. The workspace pays from then on. Nothing else
   * moves work that is not done off a device. Answers `changed_elsewhere` when the run is not the one that
   * the person saw, and refuses like `ask`. Repeating the request does it once.
   */
  continueOnCompany: {
    method: "POST",
    path: `${conversationPath}/company`,
    input: companyInput,
    output: conversation,
  },
  /** Asks the computer how a command stands. `commandId` is the `id` in its change. */
  command: { method: "GET", path: commandPath, input: nothing, output: commandNow },
  /** Ends one command and nothing else, for everyone who sees the thread. */
  stopCommand: {
    method: "POST",
    path: `${commandPath}/stop`,
    input: nothing,
    output: commandNow,
  },

  modelSettings: {
    method: "GET",
    path: `${workspacePath}/models`,
    input: nothing,
    output: modelSettings,
  },
  /**
   * Asks the endpoint first, and saves only if it answers. Another address or key also has to pass
   * the test of every model on the connection. The client picks the ID, so repeating the request
   * does the same again. Answers `key_required` when the stored key cannot be kept, because the
   * address is new or the key no longer opens.
   */
  saveConnection: {
    method: "PUT",
    path: connectionPath,
    input: saveConnectionInput,
    output: connectionResult,
  },
  /** Threads on its models need another one afterwards, and so does the default. */
  removeConnection: { method: "DELETE", path: connectionPath, input: nothing, output: nothing },
  /** What the endpoint lists, without models that cannot do the work. Empty when it has no list. */
  offeredModels: {
    method: "GET",
    path: `${connectionPath}/offered`,
    input: nothing,
    output: z.array(offeredModel),
  },
  /** Tests the model and adds it only if it passes. Adding one that is there changes nothing. */
  addModel: {
    method: "POST",
    path: `${connectionPath}/models`,
    input: modelInput,
    output: connectionResult,
  },
  /** The name travels in the body, because it can contain slashes. */
  removeModel: {
    method: "POST",
    path: `${connectionPath}/models/remove`,
    input: modelInput,
    output: nothing,
  },
  setDefaultModel: {
    method: "PUT",
    path: `${workspacePath}/default-model`,
    input: pickedModel,
    output: pickedModel,
  },
  /**
   * Null means no limit. Answers `changed_elsewhere` when the unit is not the one that
   * `budgetUnitOf` its models gives.
   */
  setBudget: {
    method: "PUT",
    path: `${connectionPath}/budget`,
    input: z.object({ budget: budget.nullable() }),
    output: modelConnection,
  },

  /** The one the caller works on with this agent: their own with a private one, else the agent's. */
  computer: { method: "GET", path: computerPath, input: nothing, output: computer },
  /** Asks a worker. Repeating this while it wakes up changes nothing. */
  wakeComputer: {
    method: "POST",
    path: `${computerPath}/wake`,
    input: nothing,
    output: computer,
  },
  /** Gives a lost computer an empty home folder and wakes it up. Changes nothing for any other. */
  resetComputer: {
    method: "POST",
    path: `${computerPath}/reset`,
    input: nothing,
    output: computer,
  },
  /**
   * The body is the file itself, and `FILE_NAME_HEADER` has its name. The client picks the ID, so
   * repeating the request returns the same file. Only the caller sees it until it is sent with a
   * message, and after a day without that it is deleted. Answers `file_too_large` above
   * `FILE_SIZE_LIMIT`.
   */
  uploadFile: { method: "PUT", path: filePath, input: nothing, output: threadFile },
  /** Always a download with the bytes of the file, never a page of this origin. */
  downloadFile: { method: "GET", path: filePath, input: nothing, output: z.unknown() },

  /** A computer asks to be connected. Works signed out. The code is only in this answer. */
  requestDevice: {
    method: "POST",
    path: "/api/device-requests",
    input: deviceRequestInput,
    output: deviceRequestMade,
  },
  /** For whoever opened the link. `not_found` once it was used, refused, guessed at or too old. */
  deviceRequest: {
    method: "GET",
    path: deviceRequestPath,
    input: nothing,
    output: deviceRequestPreview,
  },
  refuseDevice: { method: "DELETE", path: deviceRequestPath, input: nothing, output: nothing },
  /**
   * Makes the computer a device of the caller, once. `wrong_code` says how many tries are left, and
   * `wrong_account` that someone else is signed in than the page showed.
   */
  allowDevice: {
    method: "POST",
    path: `${workspacePath}/devices`,
    input: allowDeviceInput,
    output: nothing,
  },
  /** Only the caller’s own. Nobody else learns that they are there. */
  devices: { method: "GET", path: `${workspacePath}/devices`, input: nothing, output: devices },
  /** Has it report again. Until it has, `planUsage` says that it is reading. */
  refreshDevice: {
    method: "POST",
    path: `${workspacePath}/devices/:deviceId/refresh`,
    input: nothing,
    output: nothing,
  },
  /** Ends its connection, and the runner removes itself from the computer. */
  disconnectDevice: {
    method: "DELETE",
    path: `${workspacePath}/devices/:deviceId`,
    input: nothing,
    output: nothing,
  },
  /** The computer asks this and the next one with its key instead of a session. */
  deviceState: {
    method: "GET",
    path: "/api/device/state",
    input: nothing,
    output: deviceState,
  },
  /** The WebSocket of a device. Its messages are `toDevice` and `fromDevice`. */
  deviceConnection: {
    method: "GET",
    path: "/api/device/connection",
    input: nothing,
    output: z.unknown(),
  },

  /** Works signed out. The token travels in the body to stay out of server logs. */
  previewInvitation: {
    method: "POST",
    path: "/api/join/preview",
    input: joinInput,
    output: joinPreview,
  },
  /**
   * Creates an account for the invited address, whoever may sign up otherwise. Works signed out and
   * signs nobody in. The emailed token already proves the address.
   */
  signUpInvited: {
    method: "POST",
    path: "/api/join/sign-up",
    input: inviteeInput,
    output: nothing,
  },
  /** Repeating this after joining succeeds and changes nothing. */
  acceptInvitation: {
    method: "POST",
    path: "/api/join",
    input: joinInput,
    output: workspaceSummary,
  },
} as const satisfies Record<string, Endpoint>;

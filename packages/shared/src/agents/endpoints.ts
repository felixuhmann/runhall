import { z } from "zod";
import {
  agentPath,
  countingNumber,
  inWorkspace,
  nothing,
  ofAgent,
  workspacePath,
} from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import {
  agent,
  agentChange,
  agentSummary,
  agentVersion,
  createAgentInput,
  mentions,
  restoreAgentInput,
  saveAgentInput,
  setAgentRolesInput,
  shareAgentInput,
  updateAgentInput,
} from "./agent.ts";
import { personNote, saveNoteInput } from "./note.ts";

const ofVersion = ofAgent.extend({ number: countingNumber });
const ofShare = ofAgent.extend({ userId: id });

export const agents = {
  /** Those the caller can use or edit, by name. */
  listMentions: {
    method: "GET",
    path: `${agentPath}/mentions`,
    param: ofAgent,
    response: mentions,
  },
  list: {
    method: "GET",
    path: `${workspacePath}/agents`,
    param: inWorkspace,
    response: z.array(agentSummary),
  },
  /**
   * The client picks the ID, so repeating the request returns the same agent. Repeating it with
   * other values answers `already_created`, and so does the ID of a deleted agent. Answers
   * `model_removed` when the model is gone.
   */
  create: {
    method: "PUT",
    path: agentPath,
    param: ofAgent,
    json: createAgentInput,
    response: agent,
  },
  read: { method: "GET", path: agentPath, param: ofAgent, response: agent },
  /** The five pages it changed last, without those that the caller cannot open. */
  listChanges: {
    method: "GET",
    path: `${agentPath}/changes`,
    param: ofAgent,
    response: z.array(agentChange),
  },
  /**
   * New instructions or another model make a new version. A new name or face applies to everyone at
   * once. Answers `changed_elsewhere` when someone saved after `base`. Saving what the agent already
   * is changes nothing.
   */
  save: { method: "PATCH", path: agentPath, param: ofAgent, json: saveAgentInput, response: agent },
  /** Its threads end and are deleted, everyone's. */
  delete: { method: "DELETE", path: agentPath, param: ofAgent, response: nothing },
  /** Newest first. */
  listVersions: {
    method: "GET",
    path: `${agentPath}/versions`,
    param: ofAgent,
    response: z.array(agentVersion),
  },
  /** Adds a new version that says what this one did. Refuses like `saveAgent`. */
  restore: {
    method: "POST",
    path: `${agentPath}/versions/:number/restore`,
    param: ofVersion,
    json: restoreAgentInput,
    response: agent,
  },
  /** New teammates get the newest version. Those who have the agent keep theirs. */
  share: {
    method: "POST",
    path: `${agentPath}/shares`,
    param: ofAgent,
    json: shareAgentInput,
    response: agent,
  },
  /** Stops what the agent is doing for this teammate, and hides it and its threads from them. */
  stopSharing: {
    method: "DELETE",
    path: `${agentPath}/shares/:userId`,
    param: ofShare,
    response: agent,
  },
  /**
   * Replaces the roles a public agent reads with and those that may edit it. It applies at once,
   * also to runs under way. Answers `invalid` for a private agent or a role that does not exist,
   * and `changed_elsewhere` when the roles are no longer those of `base`.
   */
  setRoles: {
    method: "PUT",
    path: `${agentPath}/roles`,
    param: ofAgent,
    json: setAgentRolesInput,
    response: agent,
  },
  /** Moves the caller to this version, never back to an older one. Its creator always has the newest. */
  update: {
    method: "POST",
    path: `${agentPath}/update`,
    param: ofAgent,
    json: updateAgentInput,
    response: agent,
  },
  /**
   * What the agent knows about the caller, whom nobody else can ask about. Answers `not_found` for
   * an agent the caller cannot use.
   */
  readNote: { method: "GET", path: `${agentPath}/note`, param: ofAgent, response: personNote },
  /**
   * Answers `changed_elsewhere` when someone saved after `baseRevision`. Saving what the note
   * already says changes nothing. An empty text also deletes every earlier revision.
   */
  saveNote: {
    method: "PUT",
    path: `${agentPath}/note`,
    param: ofAgent,
    json: saveNoteInput,
    response: personNote,
  },
} as const satisfies Contracts;

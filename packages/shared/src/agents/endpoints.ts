import { z } from "zod";
import { agentPath, nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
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

export const agentsEndpoints = {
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
} as const satisfies Endpoints;

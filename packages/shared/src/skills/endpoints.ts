import { z } from "zod";
import { countingNumber, inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { installSkillsInput, previewSkillsInput, skillPreview } from "./install.ts";
import { plugin, removePluginInput } from "./plugin.ts";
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
} from "./skill.ts";

const skillPath = `${workspacePath}/skills/:skillId` as const;
const ofPlugin = inWorkspace.extend({ pluginId: id });
const ofSkill = inWorkspace.extend({ skillId: id });
const ofVersion = ofSkill.extend({ number: countingNumber });
const ofSkillAndAgent = ofSkill.extend({ agentId: id });

export const plugins = {
  /** Those for everyone, the caller’s own and those of agents they can use, by name. */
  list: {
    method: "GET",
    path: `${workspacePath}/plugins`,
    param: inWorkspace,
    response: z.array(plugin),
  },
  /**
   * Archives its skills and removes its servers with all their accounts. Answers `changed_elsewhere`
   * when these are not the parts that the person saw, and `forbidden` when it has a server that the
   * caller may not remove, or belongs to an agent that they cannot edit.
   */
  remove: {
    method: "DELETE",
    path: `${workspacePath}/plugins/:pluginId`,
    param: ofPlugin,
    json: removePluginInput,
    response: nothing,
  },
} as const satisfies Contracts;

export const skills = {
  /** Team skills, the caller's own and those of agents they can use, with archived ones, by name. */
  list: {
    method: "GET",
    path: `${workspacePath}/skills`,
    param: inWorkspace,
    response: z.array(skillSummary),
  },
  /**
   * The client picks the ID, so repeating the request returns the same skill. A repeat that says
   * something else answers `already_created`. Answers `skill_exists` when one in use has the name,
   * which counts within one agent only for a skill of that agent, and `skill_refused` with what is
   * wrong. Whatever adds or changes a skill that someone added for one agent answers `forbidden` to
   * those who cannot edit it. What an agent learned itself, everyone who uses it can change.
   */
  create: {
    method: "PUT",
    path: skillPath,
    param: ofSkill,
    json: createSkillInput,
    response: skill,
  },
  read: { method: "GET", path: skillPath, param: ofSkill, response: skill },
  /**
   * Adds a version with the whole folder. Runs under way keep theirs. Answers `changed_elsewhere`
   * when someone saved after `base`, `skill_pinned` for a skill from GitHub, and otherwise refuses
   * like `createSkill`. Saving what it already says changes nothing.
   */
  save: { method: "PATCH", path: skillPath, param: ofSkill, json: saveSkillInput, response: skill },
  /** Takes it out of every list and frees its name. Runs, agents and its history still name it. */
  archive: { method: "DELETE", path: skillPath, param: ofSkill, response: nothing },
  /** Brings an archived one back, where it was switched on too. Answers `skill_exists`. */
  unarchive: { method: "POST", path: `${skillPath}/unarchive`, param: ofSkill, response: skill },
  /** Newest first. */
  listVersions: {
    method: "GET",
    path: `${skillPath}/versions`,
    param: ofSkill,
    response: z.array(skillVersionSummary),
  },
  readVersion: {
    method: "GET",
    path: `${skillPath}/versions/:number`,
    param: ofVersion,
    response: skillVersion,
  },
  /** The path travels in the body, because it can contain slashes. */
  readFile: {
    method: "POST",
    path: `${skillPath}/versions/:number/file`,
    param: ofVersion,
    json: skillFileInput,
    response: skillFileText,
  },
  zip: {
    method: "GET",
    path: `${skillPath}/versions/:number/zip`,
    param: ofVersion,
    response: skillZip,
  },
  /** Adds a new version with the folder of this one. Refuses like `saveSkill`, also from GitHub. */
  restore: {
    method: "POST",
    path: `${skillPath}/versions/:number/restore`,
    param: ofVersion,
    json: restoreSkillInput,
    response: skill,
  },
  /**
   * A skill of its own that people can edit. Its first version names where it comes from. Repeats
   * and refuses like `createSkill`.
   */
  copy: {
    method: "POST",
    path: `${skillPath}/copy`,
    param: ofSkill,
    json: copySkillInput,
    response: skill,
  },
  /**
   * Shows a Mine skill or one of an agent to everyone, for good. It stays on for that agent, unless
   * it is archived. Answers `skill_exists`.
   */
  shareWithTeam: { method: "POST", path: `${skillPath}/team`, param: ofSkill, response: skill },
  /** Answers `invalid` for all but team skills. */
  setForAll: {
    method: "PUT",
    path: `${skillPath}/for-all`,
    param: ofSkill,
    json: setSkillForAllInput,
    response: skill,
  },
  /**
   * Saves a version of the agent with this skill switched on or off, whatever else changed in it.
   * Answers `skill_gone` for a Mine skill and a public agent, and for the own skill of an agent.
   */
  setForAgent: {
    method: "PUT",
    path: `${skillPath}/agents/:agentId`,
    param: ofSkillAndAgent,
    json: switchSkillInput,
    response: skill,
  },
  /**
   * Looks at the source on GitHub for other contents, at most once an hour unless a person asks.
   * It changes nothing that agents use. Answers `skill_refused` when the source cannot be read.
   */
  check: {
    method: "POST",
    path: `${skillPath}/check`,
    param: ofSkill,
    json: checkSkillInput,
    response: skill,
  },
  /** What applying that commit to that version changes. The answer to one input never changes. */
  readUpdate: {
    method: "POST",
    path: `${skillPath}/update/changes`,
    param: ofSkill,
    json: applySkillUpdateInput,
    response: skillUpdate,
  },
  /** Installs exactly the commit that was shown, as a new version. Refuses like `saveSkill`. */
  applyUpdate: {
    method: "POST",
    path: `${skillPath}/update`,
    param: ofSkill,
    json: applySkillUpdateInput,
    response: skill,
  },
  /** Lists what is there, runs nothing and stores nothing. Answers `skill_refused`. */
  preview: {
    method: "POST",
    path: `${workspacePath}/skill-sources/preview`,
    param: inWorkspace,
    json: previewSkillsInput,
    response: skillPreview,
  },
  /**
   * Installs all chosen folders or none. From GitHub, it reads the commit of the preview again.
   * Repeats and refuses like `createSkill`, and answers `forbidden` for a server that the caller may
   * not add.
   */
  install: {
    method: "POST",
    path: `${workspacePath}/skill-sources/install`,
    param: inWorkspace,
    json: installSkillsInput,
    response: z.array(skillSummary),
  },
} as const satisfies Contracts;

import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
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

export const skillsEndpoints = {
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
} as const satisfies Endpoints;

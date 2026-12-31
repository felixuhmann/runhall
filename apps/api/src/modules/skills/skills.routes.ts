import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { copySkill, createSkill, saveSkill } from "./change.service.ts";
import { installSkills, previewSkills } from "./install.service.ts";
import { listPlugins, removePlugin } from "./plugins.service.ts";
import {
  archiveSkill,
  listAllSkills,
  makeTeamSkill,
  readSkill,
  setSkillForAll,
  switchSkillOf,
  unarchiveSkill,
} from "./skills.service.ts";
import { applySkillUpdate, checkSkill, readSkillUpdate } from "./updates.service.ts";
import {
  listSkillVersions,
  readSkillFile,
  readSkillVersion,
  restoreSkill,
  zipSkill,
} from "./versions.service.ts";

const { plugins, skills } = api;

export const skillRoutes = new Hono<AppEnv>();

skillRoutes.get(
  plugins.list.path,
  defineHandler(plugins.list)(({ var: { runtime, actor } }, { param }) =>
    listPlugins(runtime, actor, param.workspaceId),
  ),
);
skillRoutes.delete(
  plugins.remove.path,
  defineHandler(plugins.remove)(({ var: { runtime, actor } }, { param, json }) =>
    removePlugin(runtime, actor, param, json),
  ),
);
skillRoutes.get(
  skills.list.path,
  defineHandler(skills.list)(({ var: { runtime, actor } }, { param }) =>
    listAllSkills(runtime, actor, param.workspaceId),
  ),
);
skillRoutes.put(
  skills.create.path,
  defineHandler(skills.create)(({ var: { runtime, actor } }, { param, json }) =>
    createSkill(runtime, actor, param, json),
  ),
);
skillRoutes.get(
  skills.read.path,
  defineHandler(skills.read)(({ var: { runtime, actor } }, { param }) =>
    readSkill(runtime, actor, param),
  ),
);
skillRoutes.patch(
  skills.save.path,
  defineHandler(skills.save)(({ var: { runtime, actor } }, { param, json }) =>
    saveSkill(runtime, actor, param, json),
  ),
);
skillRoutes.delete(
  skills.archive.path,
  defineHandler(skills.archive)(({ var: { runtime, actor } }, { param }) =>
    archiveSkill(runtime, actor, param),
  ),
);
skillRoutes.post(
  skills.unarchive.path,
  defineHandler(skills.unarchive)(({ var: { runtime, actor } }, { param }) =>
    unarchiveSkill(runtime, actor, param),
  ),
);
skillRoutes.get(
  skills.listVersions.path,
  defineHandler(skills.listVersions)(({ var: { runtime, actor } }, { param }) =>
    listSkillVersions(runtime, actor, param),
  ),
);
skillRoutes.get(
  skills.readVersion.path,
  defineHandler(skills.readVersion)(({ var: { runtime, actor } }, { param }) =>
    readSkillVersion(runtime, actor, param, param.number),
  ),
);
skillRoutes.post(
  skills.readFile.path,
  defineHandler(skills.readFile)(({ var: { runtime, actor } }, { param, json }) =>
    readSkillFile(runtime, actor, param, param.number, json.path),
  ),
);
skillRoutes.get(
  skills.zip.path,
  defineHandler(skills.zip)(({ var: { runtime, actor } }, { param }) =>
    zipSkill(runtime, actor, param, param.number),
  ),
);
skillRoutes.post(
  skills.restore.path,
  defineHandler(skills.restore)(({ var: { runtime, actor } }, { param, json }) =>
    restoreSkill(runtime, actor, param, param.number, json.base),
  ),
);
skillRoutes.post(
  skills.copy.path,
  defineHandler(skills.copy)(({ var: { runtime, actor } }, { param, json }) =>
    copySkill(runtime, actor, param, json),
  ),
);
skillRoutes.post(
  skills.shareWithTeam.path,
  defineHandler(skills.shareWithTeam)(({ var: { runtime, actor } }, { param }) =>
    makeTeamSkill(runtime, actor, param),
  ),
);
skillRoutes.put(
  skills.setForAll.path,
  defineHandler(skills.setForAll)(({ var: { runtime, actor } }, { param, json }) =>
    setSkillForAll(runtime, actor, param, json.forAll),
  ),
);
skillRoutes.put(
  skills.setForAgent.path,
  defineHandler(skills.setForAgent)(({ var: { runtime, actor } }, { param, json }) =>
    switchSkillOf(runtime, actor, param, json.isOn),
  ),
);
skillRoutes.post(
  skills.check.path,
  defineHandler(skills.check)(({ var: { runtime, actor } }, { param, json }) =>
    checkSkill(runtime, actor, param, json.isAsked),
  ),
);
skillRoutes.post(
  skills.readUpdate.path,
  defineHandler(skills.readUpdate)(({ var: { runtime, actor } }, { param, json }) =>
    readSkillUpdate(runtime, actor, param, json),
  ),
);
skillRoutes.post(
  skills.applyUpdate.path,
  defineHandler(skills.applyUpdate)(({ var: { runtime, actor } }, { param, json }) =>
    applySkillUpdate(runtime, actor, param, json),
  ),
);
skillRoutes.post(
  skills.preview.path,
  defineHandler(skills.preview)(({ var: { runtime, actor } }, { param, json }) =>
    previewSkills(runtime, actor, param.workspaceId, json),
  ),
);
skillRoutes.post(
  skills.install.path,
  defineHandler(skills.install)(({ var: { runtime, actor } }, { param, json }) =>
    installSkills(runtime, actor, param.workspaceId, json),
  ),
);

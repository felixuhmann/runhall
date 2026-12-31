import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { listMentions } from "../threads/conversations.service.ts";
import {
  deleteAgent,
  listAgents,
  readAgent,
  readAgentChanges,
  updateAgent,
} from "./agents.service.ts";
import { createAgent, saveAgent } from "./change.service.ts";
import { readNote, saveNote } from "./notes.service.ts";
import { setAgentRoles, shareAgent, stopSharingAgent } from "./sharing.service.ts";
import { listAgentVersions, restoreAgent } from "./versions.service.ts";

const { agents } = api;

export const agentRoutes = new Hono<AppEnv>();

agentRoutes.get(
  agents.list.path,
  defineHandler(agents.list)(({ var: { runtime, actor } }, { param }) =>
    listAgents(runtime, actor, param.workspaceId),
  ),
);
agentRoutes.put(
  agents.create.path,
  defineHandler(agents.create)(({ var: { runtime, actor } }, { param, json }) =>
    createAgent(runtime, actor, param, json),
  ),
);
agentRoutes.get(
  agents.read.path,
  defineHandler(agents.read)(({ var: { runtime, actor } }, { param }) =>
    readAgent(runtime, actor, param),
  ),
);
agentRoutes.get(
  agents.listChanges.path,
  defineHandler(agents.listChanges)(({ var: { runtime, actor } }, { param }) =>
    readAgentChanges(runtime, actor, param),
  ),
);
agentRoutes.patch(
  agents.save.path,
  defineHandler(agents.save)(({ var: { runtime, actor } }, { param, json }) =>
    saveAgent(runtime, actor, param, json),
  ),
);
agentRoutes.delete(
  agents.delete.path,
  defineHandler(agents.delete)(({ var: { runtime, actor } }, { param }) =>
    deleteAgent(runtime, actor, param),
  ),
);
agentRoutes.get(
  agents.listVersions.path,
  defineHandler(agents.listVersions)(({ var: { runtime, actor } }, { param }) =>
    listAgentVersions(runtime, actor, param),
  ),
);
agentRoutes.post(
  agents.restore.path,
  defineHandler(agents.restore)(({ var: { runtime, actor } }, { param, json }) =>
    restoreAgent(runtime, actor, param, param.number, json.base),
  ),
);
agentRoutes.post(
  agents.share.path,
  defineHandler(agents.share)(({ var: { runtime, actor } }, { param, json }) =>
    shareAgent(runtime, actor, param, json.userIds),
  ),
);
agentRoutes.delete(
  agents.stopSharing.path,
  defineHandler(agents.stopSharing)(({ var: { runtime, actor } }, { param }) =>
    stopSharingAgent(runtime, actor, param, param.userId),
  ),
);
agentRoutes.put(
  agents.setRoles.path,
  defineHandler(agents.setRoles)(({ var: { runtime, actor } }, { param, json }) =>
    setAgentRoles(runtime, actor, param, json),
  ),
);
agentRoutes.post(
  agents.update.path,
  defineHandler(agents.update)(({ var: { runtime, actor } }, { param, json }) =>
    updateAgent(runtime, actor, param, json.version),
  ),
);
agentRoutes.get(
  agents.readNote.path,
  defineHandler(agents.readNote)(({ var: { runtime, actor } }, { param }) =>
    readNote(runtime, actor, param),
  ),
);
agentRoutes.put(
  agents.saveNote.path,
  defineHandler(agents.saveNote)(({ var: { runtime, actor } }, { param, json }) =>
    saveNote(runtime, actor, param, json),
  ),
);
agentRoutes.get(
  agents.listMentions.path,
  defineHandler(agents.listMentions)(({ var: { runtime, actor } }, { param }) =>
    listMentions(runtime, actor, param),
  ),
);

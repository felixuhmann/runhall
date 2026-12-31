import { z } from "zod";
import { chosenTools } from "../connections/connection.ts";
import { SEAT_LIMIT } from "../limits.ts";
import { pickedModel, threadModel } from "../models/model.ts";
import { namedAgent } from "../names.ts";
import {
  UNPRINTABLE,
  id,
  instant,
  printable,
  printableLines,
  versionNumber,
  name,
} from "../primitives.ts";
import { agentSkillIds } from "../skills/skill.ts";

const INSTRUCTIONS_LENGTH = 20_000;
/** The constructor, because the compiler targets a version without the flag. */
const oneEmoji = new RegExp(String.raw`^\p{RGI_Emoji}$`, "v");
const agentFace = z.string().regex(oneEmoji, "Choose one emoji.");
const agentName = name.max(40, "Use 40 characters or fewer.").regex(printable, UNPRINTABLE);
/** `model` is what new threads start on. Null when there is none to pick. */
export const agentInput = z.object({
  name: agentName,
  face: agentFace,
  instructions: z
    .string()
    .trim()
    .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
    .min(1, "Write what the agent should do.")
    .max(
      INSTRUCTIONS_LENGTH,
      `Use ${INSTRUCTIONS_LENGTH.toLocaleString("en")} characters or fewer.`,
    )
    .regex(printableLines, UNPRINTABLE),
  model: pickedModel.nullable(),
  /** The skills switched on. Someone else’s Mine skill can be among them. It works only for them. */
  skillIds: agentSkillIds,
});
/** More roles than a workspace of this size ever has. */
const roleIds = z.array(id).max(100);
/**
 * The roles a public agent reads with, and the roles whose people may edit it. Whoever holds every
 * role in `reads` can use it, so everyone can when there is none.
 */
const agentRoles = z.object({ reads: roleIds, edits: roleIds });
/** `base` is what the person saw, so that the choice of someone else is never lost unseen. */
export const setAgentRolesInput = agentRoles.extend({ base: agentRoles });
/**
 * A private agent works with the access of whoever talks to it. A public one works with its own
 * roles. The kind never changes.
 */
const agentAccess = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("private") }),
  agentRoles.extend({ kind: z.literal("public") }),
]);
export const createAgentInput = agentInput.extend({ access: agentAccess });
/** `base` is what the person saw when they began to edit. */
export const saveAgentInput = agentInput.extend({
  base: z.object({ version: versionNumber, name: z.string(), face: z.string() }),
});
/** `base` is the newest version the person saw. */
export const restoreAgentInput = z.object({ base: versionNumber });
export const shareAgentInput = z.object({ userIds: z.array(id).min(1).max(SEAT_LIMIT) });
/** The newest version the person saw. */
export const updateAgentInput = z.object({ version: versionNumber });

export const agentSummary = namedAgent.extend({
  access: agentAccess,
  canEdit: z.boolean(),
  /** False for someone who can only edit it. */
  canUse: z.boolean(),
  /** Whether a version waits that is newer than the one the caller uses. */
  isNewer: z.boolean(),
});
/** The last change that an agent made to a page, under the title that the page has now. */
export const agentChange = z.object({
  page: z.object({ id, title: z.string() }),
  at: instant,
  /** Where it did that. Null for someone who cannot open the thread. */
  thread: z.object({ agentId: id, conversationId: id }).nullable(),
});
export const agentVersion = z.object({
  tools: chosenTools,
  number: versionNumber,
  instructions: z.string(),
  /** Null when it has none, also because that model was removed. */
  model: pickedModel.nullable(),
  skillIds: agentSkillIds,
  by: z.string(),
  at: instant,
});
export const agent = agentSummary.extend({
  /** The first line of the instructions that the caller's version has. */
  job: z.string(),
  creator: z.object({ userId: id, name: z.string() }),
  /** What it does in the threads that the caller can open. Waiting means for a person. */
  state: z.enum(["working", "waiting", "idle"]),
  /** Whether it looks back on longer work and improves its skills. */
  learns: z.boolean(),
  newest: agentVersion,
  /**
   * The version the caller uses, which is always the newest for a public agent. Null for someone
   * who can only edit it.
   */
  yours: agentVersion.nullable(),
  /**
   * What the caller chose last for an Only me thread with it, as long as that is still there. Null
   * when their next one starts on the model of the agent.
   */
  lastPicked: threadModel.nullable(),
  /** Who else uses it, and on which version. Empty for whoever cannot edit it. */
  shares: z.array(z.object({ userId: id, name: z.string(), version: versionNumber })),
});

export const mentions = z.array(
  z.discriminatedUnion("kind", [
    namedAgent.extend({ kind: z.literal("agent"), job: z.string() }),
    z.object({ id, kind: z.literal("person"), name: z.string(), email: z.string() }),
  ]),
);
export type MentionChoice = z.infer<typeof mentions>[number];

export type AgentInput = z.infer<typeof agentInput>;
export type AgentRoles = z.infer<typeof agentRoles>;
export type SetAgentRolesInput = z.infer<typeof setAgentRolesInput>;
export type AgentAccess = z.infer<typeof agentAccess>;
export type CreateAgentInput = z.infer<typeof createAgentInput>;
export type SaveAgentInput = z.infer<typeof saveAgentInput>;
export type AgentSummary = z.infer<typeof agentSummary>;
export type AgentVersion = z.infer<typeof agentVersion>;
export type Agent = z.infer<typeof agent>;

export type AgentChange = z.infer<typeof agentChange>;

export const setLearnsInput = z.object({ learns: z.boolean() });

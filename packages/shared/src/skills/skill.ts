import { z } from "zod";
import { pluginName, namedAgent } from "../names.ts";
import {
  UNPRINTABLE,
  id,
  instant,
  printable,
  printableLines,
  versionNumber,
  distinctIds,
} from "../primitives.ts";
import { audience, commit, gitHubPlace } from "./audience.ts";

const plainLines = (text: string) => text.replaceAll(/\r\n?/gu, "\n");

export const SKILL_NAME_LENGTH = 64;
export const SKILL_DESCRIPTION_LENGTH = 1024;
export const SKILL_BODY_LENGTH = 190_000;
const SKILL_FILE_LIMIT = 500;
/** Megabytes of all files of a skill together, and of one upload. */
export const SKILL_MEGABYTES = 20;
/** How many skills one message can start. */
export const STARTED_SKILL_LIMIT = 5;
/** More skills than one agent ever has switched on. */
export const AGENT_SKILL_LIMIT = 500;

export const agentSkillIds = distinctIds.max(AGENT_SKILL_LIMIT);
export const startedSkillIds = distinctIds.max(STARTED_SKILL_LIMIT);

/** The name that agents load it by, as the format of skills has it. */
export const skillName = z
  .string()
  .trim()
  .min(1, "Enter a name.")
  .max(SKILL_NAME_LENGTH, `Use ${SKILL_NAME_LENGTH} characters or fewer.`)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/u,
    "Use small letters and digits, with a hyphen between words, such as weekly-report.",
  );
const skillText = z.object({
  name: skillName,
  description: z
    .string()
    .trim()
    .overwrite(plainLines)
    .min(1, "Say what the skill does and when to use it.")
    .max(
      SKILL_DESCRIPTION_LENGTH,
      `Use ${SKILL_DESCRIPTION_LENGTH.toLocaleString("en")} characters or fewer.`,
    )
    .regex(printableLines, UNPRINTABLE),
  body: z
    .string()
    .overwrite(plainLines)
    .refine((text) => text.trim() !== "", "Write the instructions.")
    .max(SKILL_BODY_LENGTH, `Use ${SKILL_BODY_LENGTH.toLocaleString("en")} characters or fewer.`)
    .regex(printableLines, UNPRINTABLE),
});
export const filePath = z.string().min(1).max(4096);
/** The bytes in Base64. */
export const content = z.string();

export const createSkillInput = skillText.extend({
  audience,
  files: z
    .array(z.object({ path: filePath, content, isExecutable: z.boolean() }))
    .max(SKILL_FILE_LIMIT),
});
/**
 * `base` is the version the person started from. A file without `content` stays as it is there, and
 * one that is not named is removed.
 */
export const saveSkillInput = skillText.extend({
  base: versionNumber,
  reason: z.string().trim().max(200, "Use 200 characters or fewer.").regex(printable, UNPRINTABLE),
  files: z
    .array(z.object({ path: filePath, content: content.nullable(), isExecutable: z.boolean() }))
    .max(SKILL_FILE_LIMIT),
});
export const restoreSkillInput = z.object({ base: versionNumber });
/** `id` is for the copy, and `version` is the one that gets copied. */
export const copySkillInput = z.object({
  id,
  version: versionNumber,
  name: skillName,
  audience,
});
export const checkSkillInput = z.object({
  /** Also when the last look was less than an hour ago. */
  isAsked: z.boolean(),
});
/** From this version to this commit, both to see what changes and to apply it. */
export const applySkillUpdateInput = z.object({ base: versionNumber, commit });
export const setSkillForAllInput = z.object({ forAll: z.boolean() });
export const switchSkillInput = z.object({ isOn: z.boolean() });
export const skillFileInput = z.object({ path: filePath });

const skillSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("written") }),
  z.object({ kind: z.literal("uploaded") }),
  gitHubPlace.extend({
    kind: z.literal("github"),
    /** The commit its newest version was installed from. */
    commit,
    /** The commit of a newer version that waits to be applied, or null. */
    latest: commit.nullable(),
  }),
]);

export const skillSummary = z.object({
  requires: z.array(z.string()),
  id,
  name: z.string(),
  description: z.string(),
  isMine: z.boolean(),
  /** The one that brought it, or null for a skill that stands alone. */
  plugin: pluginName.nullable(),
  /** The only agent that works with it, and always does. Null for a team skill and a Mine one. */
  owner: namedAgent.nullable(),
  /** False for a skill that someone added for an agent that the caller only uses. */
  canEdit: z.boolean(),
  /** The ID of the agent that learned it and so always has it, also once it is a team skill. */
  maker: id.nullable(),
  isArchived: z.boolean(),
  /** Whether every agent has it switched on. */
  forAll: z.boolean(),
  source: skillSource,
  version: versionNumber,
  by: z.string(),
  at: instant,
  /** Its owner, and those the caller can see that learned it or have it switched on, by name. */
  agents: z.array(namedAgent),
});
export const skillFile = z.object({
  path: z.string(),
  size: z.int(),
  isScript: z.boolean(),
  isExecutable: z.boolean(),
});
export const skillVersionSummary = z.object({
  number: versionNumber,
  name: z.string(),
  /** What changed, or empty. */
  reason: z.string(),
  commit: commit.nullable(),
  by: z.string(),
  at: instant,
});
/** What else `SKILL.md` says about it, such as its license and what it needs. */
export const details = z.array(z.object({ name: z.string(), value: z.string() }));
export const skillVersion = skillVersionSummary.extend({
  description: z.string(),
  body: z.string(),
  details,
  files: z.array(skillFile),
});
export const skill = skillSummary.extend({ newest: skillVersion });
/** `text` is null for a file that is not text. */
export const skillFileText = z.object({ text: z.string().nullable() });
/** A zip with the whole folder, in Base64. */
export const skillZip = z.object({ content });

const fileState = z.object({ text: z.string().nullable(), isExecutable: z.boolean() }).nullable();
const changedFile = z.object({
  path: z.string(),
  isScript: z.boolean(),
  /** Null for a file that is new. */
  before: fileState,
  /** Null for a file that is gone. */
  after: fileState,
});
/** Scripts first. */
export const skillUpdate = z.object({ files: z.array(changedFile) });

export type CreateSkillInput = z.infer<typeof createSkillInput>;
export type SaveSkillInput = z.infer<typeof saveSkillInput>;
export type ApplySkillUpdateInput = z.infer<typeof applySkillUpdateInput>;
export type CopySkillInput = z.infer<typeof copySkillInput>;
export type SkillSource = z.infer<typeof skillSource>;
export type SkillSummary = z.infer<typeof skillSummary>;
export type SkillFile = z.infer<typeof skillFile>;
export type SkillVersionSummary = z.infer<typeof skillVersionSummary>;
export type SkillVersion = z.infer<typeof skillVersion>;
export type Skill = z.infer<typeof skill>;
export type SkillUpdate = z.infer<typeof skillUpdate>;

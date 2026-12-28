import { z } from "zod";

const id = z.uuid().toLowerCase();
const instant = z.iso.datetime();
const versionNumber = z.int().positive();
const commit = z.string().regex(/^[a-f0-9]{40}$/u);

/** Characters that PostgreSQL cannot store, or that nobody typed on purpose. */
const UNPRINTABLE = "This contains characters that cannot be saved.";
const printable = /^[^\p{Cc}\p{Cs}]*$/u;
const printableLines = /^(?:[^\p{Cc}\p{Cs}]|[\t\n])*$/u;
const plainLines = (text: string) => text.replaceAll(/\r\n?/gu, "\n");

export const SKILL_NAME_LENGTH = 64;
export const SKILL_DESCRIPTION_LENGTH = 1024;
export const SKILL_BODY_LENGTH = 190_000;
export const SKILL_FILE_LIMIT = 500;
/** Megabytes of all files of a skill together, and of one upload. */
export const SKILL_MEGABYTES = 20;
/** How many skills one message can start. */
export const STARTED_SKILL_LIMIT = 5;
/** More skills than one agent ever has switched on. */
export const AGENT_SKILL_LIMIT = 500;

const distinctIds = z.array(id).overwrite((ids) => [...new Set(ids)]);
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
const filePath = z.string().min(1).max(4096);
/** The bytes in Base64. */
const content = z.string();
/** Files from a person’s computer: a zip, a folder or a single `SKILL.md`. */
const uploadedFiles = z
  .array(z.object({ path: filePath, content }))
  .min(1)
  .max(10_000);

/** Whom a skill or a plugin is for: everyone, only whoever adds it, or one agent only. */
export const audience = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("team") }),
  z.object({ kind: z.literal("mine") }),
  z.object({ kind: z.literal("agent"), agentId: id }),
]);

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

/** Where on GitHub one or more skills are. `ref` is a branch, a tag or a commit. */
export const gitHubPlace = z.object({
  owner: z.string().regex(/^[a-z0-9-]+$/iu),
  repo: z.string().regex(/^(?!\.{1,2}$)[a-z0-9._-]+$/iu),
  ref: z.string().min(1).max(255),
  path: z.string().max(4096),
});
export const skillSource = z.discriminatedUnion("kind", [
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

export const namedAgent = z.object({ id, name: z.string(), face: z.string() });
export type NamedAgent = z.infer<typeof namedAgent>;

export const pluginName = z.object({ id, name: z.string() });
/** Where the newest version of a plugin was added from, and where the next one is looked for. */
export const pluginSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("uploaded") }),
  gitHubPlace.extend({ kind: z.literal("github") }),
]);
/** A package that brought skills and MCP servers. Removing it takes them all away. */
export const plugin = pluginName.extend({
  /** Whether its skills are only the caller’s. */
  isMine: z.boolean(),
  /** The only agent that works with its skills and servers. */
  owner: namedAgent.nullable(),
  source: pluginSource,
  skills: z.array(pluginName.extend({ isArchived: z.boolean(), forAll: z.boolean() })),
  servers: z.array(pluginName),
  /**
   * Its owner, or else those the caller can see that use a tool of its servers or have one of its
   * skills switched on.
   */
  agents: z.array(namedAgent),
});

/** What someone loses with a plugin, as the question named it: skills in use and servers. */
export const removePluginInput = z.object({ parts: z.array(id) });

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
const details = z.array(z.object({ name: z.string(), value: z.string() }));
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

export const previewSkillsInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("github"),
    link: z.string().trim().min(1, "Paste a link.").max(2000),
  }),
  z.object({ kind: z.literal("upload"), files: uploadedFiles }),
]);
const placed = gitHubPlace.extend({ target: z.enum(["tree", "blob", "skill"]) });
const skipped = z.object({ path: z.string(), reason: z.string() });
const serverBase = z.object({ id, address: z.string().max(2048) });
export const skillPreview = z.object({
  /** Null without a `plugin.json`. */
  plugin: z
    .object({
      name: z.string(),
      /** Where it was added from before, once for each audience. */
      installed: z.array(z.object({ audience, source: pluginSource })),
      /** Other plugins from this same place, such as this one before it got another name. */
      others: z.array(z.object({ audience, name: z.string() })),
      /** What it brought before and no longer has. It stays until someone removes it. */
      gone: z.array(pluginName.extend({ kind: z.enum(["skill", "server"]), audience })),
    })
    .nullable(),
  servers: z.array(
    z.object({
      name: z.string(),
      address: z.string(),
      /** What is there already, once for everyone and for each agent. Servers are never Mine. */
      installed: z.array(
        serverBase.extend({ audience, state: z.enum(["same", "manual", "changed"]) }),
      ),
    }),
  ),
  /** What to send back to install exactly what is shown. Null for an upload. */
  gitHub: z.object({ source: placed, commit }).nullable(),
  skills: z.array(
    z.object({
      /** The folder it is in. Empty at the top. */
      path: z.string(),
      installed: z.array(
        z.object({
          id,
          version: versionNumber,
          audience,
          archived: z.boolean(),
          /** The name of the plugin it is a part of now. Null for one that stands alone. */
          plugin: z.string().nullable(),
          /**
           * `review`: its source has a newer version, which has its own review. `changed`: installing
           * replaces it.
           */
          state: z.enum(["same", "review", "changed"]),
        }),
      ),
      /** Why it cannot be installed, or null. */
      problem: z.string().nullable(),
      /** Null when it could not be read. */
      skill: z
        .object({
          name: z.string(),
          description: z.string(),
          requires: z.array(z.string()),
          body: z.string(),
          details,
          files: z.array(skillFile),
          skipped: z.array(skipped),
          warnings: z.array(z.string()),
        })
        .nullable(),
    }),
  ),
  skipped: z.array(skipped),
});
export const installSkillsInput = z
  .object({
    from: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("github"), source: placed, commit }),
      z.object({ kind: z.literal("upload"), files: uploadedFiles }),
    ]),
    /** Servers of a Mine plugin are for everyone. */
    audience,
    /** A fresh ID per folder, or the ID and version of an installed plugin skill. */
    skills: z.array(z.object({ id, path: z.string(), base: versionNumber.nullable() })).max(100),
    servers: z.array(z.object({ name: z.string(), base: serverBase.nullable() })).max(20),
  })
  .refine(({ skills, servers }) => skills.length + servers.length > 0)
  .refine(({ servers }) => new Set(servers.map(({ name }) => name)).size === servers.length);

export type Audience = z.infer<typeof audience>;
export type CreateSkillInput = z.infer<typeof createSkillInput>;
export type SaveSkillInput = z.infer<typeof saveSkillInput>;
export type ApplySkillUpdateInput = z.infer<typeof applySkillUpdateInput>;
export type CopySkillInput = z.infer<typeof copySkillInput>;
export type PreviewSkillsInput = z.infer<typeof previewSkillsInput>;
export type InstallSkillsInput = z.infer<typeof installSkillsInput>;
export type SkillSource = z.infer<typeof skillSource>;
export type SkillSummary = z.infer<typeof skillSummary>;
export type SkillFile = z.infer<typeof skillFile>;
export type SkillVersionSummary = z.infer<typeof skillVersionSummary>;
export type SkillVersion = z.infer<typeof skillVersion>;
export type Skill = z.infer<typeof skill>;
export type SkillUpdate = z.infer<typeof skillUpdate>;
export type SkillPreview = z.infer<typeof skillPreview>;
export type RemovePluginInput = z.infer<typeof removePluginInput>;
export type Plugin = z.infer<typeof plugin>;
export type PluginSource = z.infer<typeof pluginSource>;

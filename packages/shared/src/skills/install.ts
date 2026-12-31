import { z } from "zod";
import { pluginName } from "../names.ts";
import { id, versionNumber } from "../primitives.ts";
import { gitHubPlace, audience, commit } from "./audience.ts";
import { pluginSource } from "./plugin.ts";
import { filePath, content, details, skillFile } from "./skill.ts";

/** Files from a person’s computer: a zip, a folder or a single `SKILL.md`. */
const uploadedFiles = z
  .array(z.object({ path: filePath, content }))
  .min(1)
  .max(10_000);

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

export type PreviewSkillsInput = z.infer<typeof previewSkillsInput>;
export type InstallSkillsInput = z.infer<typeof installSkillsInput>;
export type SkillPreview = z.infer<typeof skillPreview>;

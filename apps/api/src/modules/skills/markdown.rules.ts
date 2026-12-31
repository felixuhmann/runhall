import { parse, stringify } from "yaml";
import { z } from "zod";
import { SkillError } from "./files.rules.ts";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";

/** The fields of `SKILL.md` beside its name and description. */
export const frontmatterFields = z
  .object({
    license: z.string().optional(),
    compatibility: z.string().trim().min(1).max(limits.compatibility).optional(),
    metadata: z.record(z.string(), z.string()).optional(),
    "allowed-tools": z.union([z.string(), z.array(z.string())]).optional(),
  })
  .catchall(z.json());
/** Server names are hints only. A skill cannot choose an address or grant access. */
const requirement = z.union([z.string(), z.array(z.string())]);
export function requiredServers(frontmatter: unknown) {
  const fields = z
    .object({ requires: z.unknown(), metadata: z.unknown() })
    .partial()
    .safeParse(frontmatter).data;
  const metadata = z.object({ requires: z.string() }).safeParse(fields?.metadata).data;
  const value = requirement.safeParse(fields?.requires ?? metadata?.requires).data;
  const names = typeof value === "string" ? value.split(",") : (value ?? []);
  return [
    ...new Set(
      names
        .map((name) => name.trim())
        .filter((name) => name.length > 0 && name.length <= 80 && !/[\r\n]/u.test(name)),
    ),
  ].slice(0, 20);
}

const fields = frontmatterFields.extend({
  name: z.string().min(1),
  description: z.string().trim().min(1).max(limits.installedDescription),
});

function header(
  text: string,
  warnings?: Array<string>,
): z.ZodSafeParseResult<z.infer<typeof fields>> {
  try {
    const data: unknown = parse(text, { maxAliasCount: 0, logLevel: "error", stringKeys: true });
    return fields.safeParse(data, { reportInput: true });
  } catch {
    // A common unquoted description contains a colon followed by a space.
    if (warnings && /^description: +[^"' #\n].*: /mu.test(text)) {
      const fixed = text.replace(
        /^description: +([^ \n].*)$/mu,
        (_, value: string) => "description: " + JSON.stringify(value),
      );
      warnings.push("Added quotes around the description.");
      return header(fixed);
    }
    throw new SkillError("SKILL.md needs valid YAML in its frontmatter.");
  }
}

export const nameFrom = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replace(/^-/u, "")
    .slice(0, limits.name)
    .replace(/-$/u, "");

export function readMarkdown(text: string, warnings?: Array<string>) {
  if (text.length > limits.markdown) {
    throw new SkillError(
      `SKILL.md has ${text.length} characters. The limit is ${limits.markdown}.`,
    );
  }
  const match = /^\uFEFF?---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/u.exec(
    text.replaceAll("\r\n", "\n"),
  );
  if (text.includes("\0")) {
    throw new SkillError("SKILL.md is not a text file.");
  }
  if (!match) {
    throw new SkillError(
      "SKILL.md has no frontmatter. It has to begin with a name and a description between two lines of ---.",
    );
  }
  const parsed = header(match[1] ?? "", warnings);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue?.path[0] ?? "frontmatter");
    if (issue?.code === "too_big" && typeof issue.input === "string") {
      throw new SkillError(
        `The ${field} in SKILL.md has ${issue.input.length} characters. The limit is ${issue.maximum}.`,
      );
    }
    throw new SkillError(`Check the ${field} in SKILL.md.`);
  }
  const { name: original, description, ...frontmatter } = parsed.data;
  const name = nameFrom(original);
  if (!name || (!warnings && name !== original)) {
    throw new SkillError(
      `The name in SKILL.md needs 1 to ${limits.name} lowercase letters or digits, with single hyphens between words.`,
    );
  }
  if (name !== original) {
    warnings?.push(`Changed the name from “${original}” to “${name}”.`);
  }
  if (description.length > limits.description) {
    warnings?.push(
      `The description has ${description.length} characters. Agents see the first ${limits.description} in their list.`,
    );
  }
  return { name, description, frontmatter, body: match.input.slice(match[0].length) };
}

/** For a skill that is written in Runhall. */
export function parseSkill(text: string) {
  const skill = readMarkdown(text);
  if (skill.description.length > limits.description) {
    throw new SkillError(
      `The description in SKILL.md has ${skill.description.length} characters. The limit is ${limits.description}.`,
    );
  }
  if (Array.isArray(skill.frontmatter["allowed-tools"])) {
    throw new SkillError("Use a space-separated string for allowed-tools in SKILL.md.");
  }
  return skill;
}

export type Skill = ReturnType<typeof parseSkill> & {
  files: Array<{ path: string; bytes: Uint8Array; isExecutable: boolean }>;
};

type Markdown = Omit<Skill, "files">;

export const markdownOf = ({ name, description, frontmatter, body }: Markdown) =>
  "---\n" +
  stringify({ ...frontmatter, name, description }, { sortMapEntries: true, lineWidth: 0 }) +
  "---\n" +
  body;

/** What a person or an agent writes keeps to the format, also when the skill came from elsewhere. */
export function checkWritten(skill: Markdown): Markdown {
  const { "allowed-tools": tools, ...frontmatter } = skill.frontmatter;
  const joined = Array.isArray(tools) ? tools.join(" ") : tools;
  return parseSkill(
    markdownOf({
      ...skill,
      frontmatter: frontmatterFields.parse(
        joined === undefined ? frontmatter : { ...frontmatter, "allowed-tools": joined },
      ),
    }),
  );
}

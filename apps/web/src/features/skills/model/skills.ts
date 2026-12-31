import { createSkillInput, SKILL_MEGABYTES, STARTED_SKILL_LIMIT, textOf } from "@company/shared";
import type {
  Audience,
  PluginSource,
  SaveSkillInput,
  Skill,
  SkillSource,
  SkillSummary,
} from "@company/shared";

export const skillsPath = (workspaceId: string) => `/w/${workspaceId}/connections/skills`;

export const skillPath = (workspaceId: string, skillId: string) =>
  `${skillsPath(workspaceId)}/${skillId}`;

export const pluginsPath = (workspaceId: string) => `/w/${workspaceId}/connections/plugins`;

/** Whom something new is for, also while the agent is not chosen yet. */
export type AudienceChoice = Audience | { kind: "agent"; agentId: null };

export const isChosen = (audience: AudienceChoice): audience is Audience =>
  audience.kind !== "agent" || audience.agentId !== null;

export const isSameAudience = (one: AudienceChoice, other: AudienceChoice) =>
  one.kind === other.kind &&
  (one.kind !== "agent" || other.kind !== "agent" || one.agentId === other.agentId);

/** Where someone adds a skill or a plugin for `agentId`, or for the audience that has it already. */
export const audienceSearch = (audience: AudienceChoice) =>
  "?for=" + (audience.kind === "agent" ? (audience.agentId ?? "") : audience.kind);

export type SkillFileInput = SaveSkillInput["files"][number];

/** What someone writes. A file without `content` is as it was in the version they started from. */
export type SkillValues = Pick<SaveSkillInput, "name" | "description" | "body" | "files">;

export const NO_SKILL: SkillValues = { name: "", description: "", body: "", files: [] };

export const valuesOf = ({ newest: { name, description, body, files } }: Skill): SkillValues => ({
  name,
  description,
  body,
  files: files.map(({ path, isExecutable }) => ({ path, content: null, isExecutable })),
});

export const isSameSkill = (one: SkillValues, other: SkillValues) =>
  one.name === other.name &&
  one.description === other.description &&
  one.body === other.body &&
  one.files.length === other.files.length &&
  one.files.every((file) =>
    other.files.some(({ path, content }) => path === file.path && content === file.content),
  );

const written = createSkillInput.pick({ name: true, description: true, body: true });

/** What is wrong, with the name of each field. */
export const skillProblemsOf = (values: SkillValues) =>
  (written.safeParse(values).error?.issues ?? []).map(({ path, message }) => ({
    field: String(path[0]),
    message,
  }));

export function encode(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 32_768) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
  }
  return btoa(binary);
}

export const encodeText = (text: string) => encode(new TextEncoder().encode(text));

/** Null for a file that is not text. */
export const decodeText = (content: string) =>
  textOf(Uint8Array.from(atob(content), (character) => character.charCodeAt(0)));

/** The files a person chose, by their place in the folder when they chose one. */
export async function readFiles(chosen: Iterable<File>) {
  const files = [...chosen];
  if (files.reduce((sum, { size }) => sum + size, 0) > SKILL_MEGABYTES * 1_000_000) {
    throw new Error(`These files are larger than ${SKILL_MEGABYTES} MB together.`);
  }
  return Promise.all(
    files.map(async (file) => ({
      path: file.webkitRelativePath || file.name,
      content: encode(new Uint8Array(await file.arrayBuffer())),
    })),
  );
}

export const describeSource = ({ source: { kind } }: Pick<SkillSummary, "source">) =>
  ({ written: "Written here", uploaded: "Uploaded", github: "From GitHub" })[kind];

type FromGitHub = Extract<SkillSource, { kind: "github" }>;

export const shortCommit = (commit: string) => commit.slice(0, 7);

/** The folder or one file of it on GitHub, as it was at a commit. */
export const gitHubLink = (
  { owner, repo, path }: Pick<FromGitHub, "owner" | "repo" | "path">,
  commit: string,
  file?: string,
) =>
  [
    `https://github.com/${owner}/${repo}`,
    file === undefined ? "tree" : "blob",
    commit,
    ...[path, file ?? ""].flatMap((part) => (part ? [encodeURI(part).replaceAll("#", "%23")] : [])),
  ].join("/");

/** Where a plugin was added from. `HEAD` is the default branch, which needs no name. */
export const placeOf = ({ owner, repo, ref, path }: Extract<PluginSource, { kind: "github" }>) =>
  [owner, repo, path].filter(Boolean).join("/") + (ref === "HEAD" ? "" : " at " + ref);

type Named = Pick<SkillSummary, "id" | "name" | "description">;

/** What someone types after `/`, up to the caret. */
const typing = /(?<=^|\s)\/([\w-]*)$/u;

/** The skill name that is being typed at the caret, and where it begins. */
export function typedAt(text: string, caret: number): { start: number; query: string } | null {
  const [token, query] = typing.exec(text.slice(0, caret)) ?? [];
  return token === undefined || query === undefined
    ? null
    : { start: caret - token.length, query: query.toLowerCase() };
}

/** Names that begin with it first, then other matches. */
export function matching<Skill extends Named>(skills: Array<Skill>, query: string): Array<Skill> {
  const rank = ({ name, description }: Named) =>
    name.startsWith(query)
      ? 0
      : name.includes(query)
        ? 1
        : description.toLowerCase().includes(query)
          ? 2
          : 3;
  return skills
    .filter((skill) => rank(skill) < 3)
    .toSorted((one, other) => rank(one) - rank(other));
}

/** The names in a text that stand after a slash as a word of their own. */
export const namesIn = (text: string): Array<string> =>
  [...text.matchAll(/(?<=^|\s)\/([a-z0-9-]+)(?![\w/-])/gu)].map(([, name = ""]) => name);

/**
 * The skills that a message starts, by the `/name` of each. Two can have one name, and then the one
 * that was `picked` counts, or else the first. Other words with a slash say nothing.
 */
export function startedIn(
  text: string,
  skills: Array<Named>,
  picked: ReadonlyMap<string, string>,
): Array<string> {
  const ids = namesIn(text).flatMap(
    (name) => picked.get(name) ?? skills.find((skill) => skill.name === name)?.id ?? [],
  );
  return [...new Set(ids)].slice(0, STARTED_SKILL_LIMIT);
}

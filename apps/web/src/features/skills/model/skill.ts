import { createSkillInput } from "@company/shared";
import type { Audience, SaveSkillInput, Skill } from "@company/shared";
import { decodeText, encodeText } from "./files.ts";

/** Whom something new is for, also while the agent is not chosen yet. */
export type AudienceChoice = Audience | { kind: "agent"; agentId: null };

export const isChosen = (audience: AudienceChoice): audience is Audience =>
  audience.kind !== "agent" || audience.agentId !== null;

export const isSameAudience = (one: AudienceChoice, other: AudienceChoice) =>
  one.kind === other.kind &&
  (one.kind !== "agent" || other.kind !== "agent" || one.agentId === other.agentId);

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

/** The words in it that are not saved, as text to copy. Files that are not text cannot be in it. */
export const writtenIn = ({ name, description, body, files }: SkillValues, reason = "") => {
  const texts = files.flatMap(({ path, content }) => {
    const text = content === null ? null : decodeText(content);
    return text === null ? [] : [`${path}\n${text}`];
  });
  return [name, description, body, ...texts, ...(reason ? [`What changed: ${reason}`] : [])].join(
    "\n\n",
  );
};

/** Adds files. One that is there already gets the new text and keeps whether it can run. */
export function withFiles(
  files: Array<SkillFileInput>,
  added: Array<{ path: string; content: string }>,
) {
  const next = new Map(files.map((file) => [file.path, file]));
  for (const file of added) {
    next.set(file.path, { ...file, isExecutable: next.get(file.path)?.isExecutable ?? false });
  }
  return [...next.values()].toSorted((one, other) => one.path.localeCompare(other.path));
}

/** The files of a skill that is new. Each needs its content, also an empty one. */
export const newFiles = (files: SkillValues["files"]) =>
  files.map((file) => ({ ...file, content: file.content ?? encodeText("") }));

const written = createSkillInput.pick({ name: true, description: true, body: true });

/** What is wrong, with the name of each field. */
export const skillProblemsOf = (values: SkillValues) =>
  (written.safeParse(values).error?.issues ?? []).map(({ path, message }) => ({
    field: String(path[0]),
    message,
  }));

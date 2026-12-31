import { createSkillInput, SKILL_MEGABYTES, textOf } from "@company/shared";
import type { Audience, SaveSkillInput, Skill } from "@company/shared";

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

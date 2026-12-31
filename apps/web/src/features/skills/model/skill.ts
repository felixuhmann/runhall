import { createSkillInput } from "@company/shared";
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

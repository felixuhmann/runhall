import { SKILL_DESCRIPTION_LENGTH, SKILL_NAME_LENGTH } from "@company/shared";

export const SKILL_LIMITS = {
  name: SKILL_NAME_LENGTH,
  /** Of a skill written in Runhall, as in the format. */
  description: SKILL_DESCRIPTION_LENGTH,
  /** Skills from elsewhere are often longer than their format allows. */
  installedDescription: 5000,
  compatibility: 500,
  markdown: 200_000,
  path: 255,
  files: 500,
  fileBytes: 5_000_000,
  folderBytes: 20_000_000,
  downloadBytes: 50_000_000,
  refAttempts: 5,
  archivePath: 4096,
  archiveEntries: 10_000,
  unpackedBytes: 100_000_000,
  compressionRatio: 200,
  skills: 100,
  depth: 6,
  downloadMs: 30_000,
  retryMinutes: 15,
};

/** What the instructions of a run say about its skills. */
export const SKILL_LIST = { characters: 18_000, skills: 150, shortDescription: 220 };
/** How many of the skills that a summary covers stay word for word. */
export const KEPT_SKILLS = 5;
/** Files that a loaded skill names one by one. The others are counted by folder. */
export const NAMED_FILES = 100;
/** Milliseconds before opening the page of a skill looks at its source again. */
export const SOURCE_CHECK_MS = 60 * 60_000;

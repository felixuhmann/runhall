/** How often a run may change hands without a new step before it counts as the cause. */
export const CLAIM_LIMIT = 5;
/** Steps in a row that make the same tool calls with the same input. */
export const REPEATS = { tell: 3, pause: 20 };
/** The part of a model’s context window that a request may fill before older steps are summarized. */
export const CONTEXT_SHARE = 0.85;
/**
 * The part of it that the messages of a copied thread may fill, and the tokens of the window where an
 * endpoint does not say.
 */
export const COPY = { share: 0.25, window: 64_000 };
/** An endpoint that asks for a longer wait than this pauses the run. */
export const LONGEST_WAIT_MS = 5 * 60_000;
/** Tests shorten these. */
export const RUN_LIMITS = {
  /** Steps without the person choosing Continue. The last one answers without tools. */
  steps: 500,
  toolSilence: 60_000,
  toolTotal: 300_000,
  discovery: 20_000,
  /** Milliseconds a computer has after it connects to say what it offers. */
  report: 2 * 60_000,
  /** Milliseconds a model may send nothing. Private addresses are often slow computers. */
  silence: 2 * 60_000,
  privateSilence: 5 * 60_000,
  /** The milliseconds before a step is tried again. After the last try the run pauses. */
  retries: [2000, 10_000, 30_000, 60_000],
  /** Steps in a thread since its agent last learned something or looked back. Then it looks back. */
  lookBackSteps: 10,
  /** Milliseconds after an answer. Whoever writes before that gets no look back. */
  quiet: 30_000,
};
/** Model requests of one look back. */
export const LOOK_BACK_REQUESTS = 8;
/** At once for each worker, beside the runs. */
export const LOOK_BACKS_AT_ONCE = 2;
/** Tasks of one request across all workers. */
export const TASKS_AT_ONCE = 5;
export const HAND_OFFS = 8;
export const RESULTS_LENGTH = 16_000;
/** Characters of the line that an agent puts into the inbox. */
export const FLAG_LENGTH = 140;

export const SKILL_LIMITS = {
  name: 64,
  /** Of a skill written in Runhall, as in the format. */
  description: 1024,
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

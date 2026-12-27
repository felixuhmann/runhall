/** How often a run may change hands without a new step before it counts as the cause. */
export const CLAIM_LIMIT = 5;
/** Steps in a row that make the same tool calls with the same input. */
export const REPEATS = { tell: 3, pause: 20 };
/** The part of a model’s context window that a request may fill before older steps are summarized. */
export const CONTEXT_SHARE = 0.85;
/** An endpoint that asks for a longer wait than this pauses the run. */
export const LONGEST_WAIT_MS = 5 * 60_000;
/** Tests shorten these. */
export const RUN_LIMITS = {
  /** Steps without the person choosing Continue. The last one answers without tools. */
  steps: 500,
  /** Milliseconds a model may send nothing. Private addresses are often slow computers. */
  silence: 2 * 60_000,
  privateSilence: 5 * 60_000,
  /** The milliseconds before a step is tried again. After the last try the run pauses. */
  retries: [2000, 10_000, 30_000, 60_000],
};
/** Tasks of one request across all workers. */
export const TASKS_AT_ONCE = 5;
export const HAND_OFFS = 8;
export const RESULTS_LENGTH = 16_000;
/** Characters of the line that an agent puts into the inbox. */
export const FLAG_LENGTH = 140;

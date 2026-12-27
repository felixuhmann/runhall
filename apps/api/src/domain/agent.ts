const JOB_LENGTH = 200;

/** What an agent does, as far as one line of a list shows it. Instructions are never empty. */
export const jobOf = (instructions: string) =>
  (instructions.split("\n", 1)[0] ?? "").replace(/^#+\s+/u, "").slice(0, JOB_LENGTH);

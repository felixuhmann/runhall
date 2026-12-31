import type { RunStatus } from "./runs.repository.ts";

/** What goes on, or could be continued. */
export const OPEN: Array<RunStatus> = ["queued", "running", "paused"];

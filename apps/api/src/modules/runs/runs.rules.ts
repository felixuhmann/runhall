import type { RunStatus } from "@company/shared";

/** What goes on, or could be continued. */
export const OPEN: Array<RunStatus> = ["queued", "running", "paused"];

export const isWaiting = ({ status }: { status: RunStatus }, jobId: string | null) =>
  status === "queued" && jobId === null;

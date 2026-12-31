import type { Desktop } from "@company/shared";

export type Awake = Extract<Desktop, { state: "awake" }>;

/**
 * Whether the picture can show without a question. Everyone who uses a public agent shares its
 * desktop, so there someone chooses to watch first. `watched` is the agent they chose.
 */
export const isWatched = (
  { isPublic }: Pick<Awake, "isPublic">,
  agentId: string,
  watched: string | null | undefined,
): boolean => !isPublic || watched === agentId;

/** What the button beside the chat adds. Null while nobody has control. */
export function describeUse({ driver, recording }: Pick<Awake, "driver" | "recording">) {
  if (recording) {
    return recording.isOver ? "Your recording waits for Done" : "You are recording a task";
  }
  if (!driver) {
    return null;
  }
  return driver.isYou ? "You have control" : `${driver.name} has control`;
}

/** How long someone keeps control without input, never less than a minute. */
export const minutesLeft = ({ remainingMs }: NonNullable<Awake["driver"]>) =>
  Math.max(1, Math.ceil(remainingMs / 60_000));

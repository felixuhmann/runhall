import { pathOf } from "@/features/editor/model/live-links";
import type { LiveTarget } from "@/features/editor/model/live-links";
import { useRoutineLink } from "@/features/routines/model/routines";

/** Where a link leads from here. A routine opens beside the chat where there is one. */
export function useLivePath(workspaceId: string) {
  const routineLink = useRoutineLink();
  return (target: LiveTarget) =>
    target.kind === "routine" ? routineLink(workspaceId, target.id) : pathOf(workspaceId, target);
}

import { useLocation, useSearchParams, matchPath } from "react-router";
import { routinePath } from "@/features/routines/model/routines";

const PARAM = "routine";
const CHATS = [
  "/w/:workspaceId/agents/:agentId",
  "/w/:workspaceId/agents/:agentId/threads/:conversationId",
  "/w/:workspaceId/agents/threads/:conversationId",
];

/** The routine in the address, which stands beside whatever is open. */
export const useOpenRoutine = () => useSearchParams()[0].get(PARAM);

/** The same screen with another routine beside it, or with none. */
export function useRoutineAt() {
  const { pathname, search } = useLocation();
  return (routineId: string | null) => {
    const params = new URLSearchParams(search);
    if (routineId) {
      params.set(PARAM, routineId);
    } else {
      params.delete(PARAM);
    }
    return { pathname, search: params.toString() };
  };
}

/** Leads to a routine: beside the chat where there is one, and else to its page. */
export function useRoutineLink() {
  const { pathname } = useLocation();
  const at = useRoutineAt();
  const chat = CHATS.map((path) => matchPath(path, pathname)).find((match) => match !== null);
  return (workspaceId: string, routineId: string) =>
    chat ? at(routineId) : routinePath(workspaceId, routineId);
}

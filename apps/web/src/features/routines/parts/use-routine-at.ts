import { useLocation, useSearchParams, matchPath } from "react-router";
import { routinePath, routinesPath } from "@/features/routines/model/routines";

const PARAM = "routine";
const SUGGESTION = "suggestion";
const CHATS = [
  "/w/:workspaceId/agents/:agentId",
  "/w/:workspaceId/agents/:agentId/threads/:conversationId",
  "/w/:workspaceId/agents/threads/:conversationId",
];

/** The routine in the address, which stands beside whatever is open. */
export const useOpenRoutine = () => useSearchParams()[0].get(PARAM);

/** The suggestion in the address, whose form is open. */
export const useOpenSuggestion = () => useSearchParams()[0].get(SUGGESTION);

function useAt(name: string) {
  const { pathname, search } = useLocation();
  return (id: string | null) => {
    const params = new URLSearchParams(search);
    if (id) {
      params.set(name, id);
    } else {
      params.delete(name);
    }
    return { pathname, search: params.toString() };
  };
}

/** The same screen with another routine beside it, or with none. */
export const useRoutineAt = () => useAt(PARAM);
/** The same screen with the form of a suggestion, or without. */
export const useSuggestionAt = () => useAt(SUGGESTION);

/** Whether a chat is open, which has room for them. */
function useIsChat() {
  const { pathname } = useLocation();
  return CHATS.some((path) => matchPath(path, pathname) !== null);
}

/** Leads to a routine: beside the chat where there is one, and else to its page. */
export function useRoutineLink() {
  const isChat = useIsChat();
  const at = useRoutineAt();
  return (workspaceId: string, routineId: string) =>
    isChat ? at(routineId) : routinePath(workspaceId, routineId);
}

/** Leads to the form of a suggestion: over the chat where there is one, and else over all routines. */
export function useSuggestionLink() {
  const isChat = useIsChat();
  const at = useSuggestionAt();
  return (workspaceId: string, suggestionId: string) =>
    isChat
      ? at(suggestionId)
      : `${routinesPath(workspaceId)}?${new URLSearchParams({ [SUGGESTION]: suggestionId })}`;
}

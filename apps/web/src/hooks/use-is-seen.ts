import { focusManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

const subscribe = (onChange: () => void) => focusManager.subscribe(onChange);

/**
 * Whether someone can see this window. One that is hidden follows nothing, because a browser opens only
 * six connections to one address for all its windows together. Queries that repeat pause by the same
 * rule.
 */
export const useIsSeen = () => useSyncExternalStore(subscribe, () => focusManager.isFocused());

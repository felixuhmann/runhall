import type { UseMutationResult } from "@tanstack/react-query";
import { useRef } from "react";

/**
 * For a change that makes or sends something, where a second one would be one too many: a double
 * click, or Enter twice, before the window shows that the first is on its way. `mutate` does nothing
 * until its own last call has succeeded or failed. What has an ID from the browser does not need it,
 * because the server knows a repeated request by its ID.
 */
export function useOneAtATime<Output, Input>(change: UseMutationResult<Output, Error, Input>) {
  const isOnItsWay = useRef(false);
  const mutate: typeof change.mutate = (...input) => {
    if (isOnItsWay.current) {
      return;
    }
    isOnItsWay.current = true;
    const free = () => {
      isOnItsWay.current = false;
    };
    change.mutateAsync(...input).then(free, free);
  };
  // Whoever waits for an answer has to get one, so this has no `mutateAsync`.
  return { ...change, mutate, mutateAsync: undefined };
}

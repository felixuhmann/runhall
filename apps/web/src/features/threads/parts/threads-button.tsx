import { MessagesSquare, PanelRight } from "lucide-react";
import { createContext, use, useLayoutEffect } from "react";
import type { Dispatch, SetStateAction } from "react";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import { useIsWide } from "@/hooks/use-wide";

interface Threads {
  isShown: boolean;
  toggle: () => void;
  setFolds: Dispatch<SetStateAction<number>>;
}
export const ThreadsContext = createContext<Threads | null>(null);

export const useAreThreadsShown = () => use(ThreadsContext)?.isShown === true;

/** In the bar of a screen that has threads beside it. */
export function ThreadsButton() {
  const isWide = useIsWide();
  const threads = use(ThreadsContext);
  if (!threads) {
    return null;
  }
  const { isShown, toggle } = threads;
  const label = isShown ? "Hide threads" : "Show threads";
  return isWide ? (
    <IconButton label={label} onClick={toggle}>
      <PanelRight aria-hidden />
    </IconButton>
  ) : (
    <Button variant="outline" size="sm" onClick={toggle}>
      <MessagesSquare aria-hidden data-icon="inline-start" />
      <span className="max-md:sr-only">Threads</span>
    </Button>
  );
}

/** Makes room for something wide in the middle for as long as it is there. */
export function useFoldedThreads(isFolded: boolean) {
  const setFolds = use(ThreadsContext)?.setFolds;
  useLayoutEffect(() => {
    if (isFolded && setFolds) {
      setFolds((folds) => folds + 1);
      return () => {
        setFolds((folds) => folds - 1);
      };
    }
  }, [isFolded, setFolds]);
}

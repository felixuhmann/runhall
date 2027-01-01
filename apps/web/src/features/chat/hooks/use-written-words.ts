import { useAui } from "@assistant-ui/react";
import { useEffect } from "react";
import type { RefObject } from "react";
import { useLocation, useNavigate } from "react-router";
import { writtenIn } from "@/features/routines/model/routines";

/** Begins the message with the words that another screen sent along. */
export function useWrittenWords(input: RefObject<HTMLTextAreaElement | null>) {
  const aui = useAui();
  const { pathname, search, ...location } = useLocation();
  const navigate = useNavigate();
  const written = writtenIn(location);
  useEffect(() => {
    if (written === null) {
      return;
    }
    const { text: before } = aui.composer.getState();
    // Someone can ask for the same words twice, and React runs this twice in development.
    if (!before.startsWith(written)) {
      aui.composer.setText(written + before);
    }
    input.current?.focus();
    // Once, and not again when someone loads the page later.
    void navigate({ pathname, search }, { replace: true, state: null });
  }, [aui, navigate, written, pathname, search, input]);
}

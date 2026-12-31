import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useFoldedThreads } from "@/features/threads/parts/threads-button";
import { useIsMobile } from "@/hooks/use-mobile";
import { COMPUTER, usePanel } from "@/hooks/use-panel";
import type { View } from "./computer-context.ts";
import { ComputerContext } from "./computer-context.ts";
import { DesktopView } from "./desktop-view.tsx";

/** The same panel opens from the chat or from a card, including a card from a task. */
export function ComputerSpace({ children }: { children: ReactNode }) {
  const [current, open] = useState<View | null>(null);
  const [watched, setWatched] = useState<string | null>(null);
  const panel = usePanel(COMPUTER);
  const isMobile = useIsMobile();
  useFoldedThreads(current !== null);
  const shared = useMemo(() => ({ open, current, watched, setWatched }), [current, watched]);
  return (
    <ComputerContext value={shared}>
      <div ref={panel.space} className="flex h-full min-h-0 flex-1">
        <div className="min-w-0 flex-1">{children}</div>
        {current ? (
          <DesktopView
            key={current.conversationId}
            {...current}
            // On a phone it fills the window, also on its side.
            panel={{ ...panel, hasRoom: panel.hasRoom && !isMobile }}
            close={() => {
              open(null);
            }}
          />
        ) : null}
      </div>
    </ComputerContext>
  );
}

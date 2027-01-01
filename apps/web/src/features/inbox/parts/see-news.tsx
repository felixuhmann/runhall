import { useEffect, useEffectEvent } from "react";
import type { NewsTarget } from "@/features/inbox/api/mark-seen";
import { useMarkNewsSeen } from "@/features/inbox/api/mutations";
import { useShell } from "@/hooks/use-shell";

/**
 * Whoever looks at something has seen its news. Only up to what is on the screen, so what came since
 * stays news. Each time it loads it tries again what failed.
 */
export function SeeNews({
  target,
  news,
  seen,
  loadedAt,
}: {
  target: NewsTarget;
  news: number;
  seen: number | null;
  loadedAt: number;
}) {
  const { workspace } = useShell();
  const markNewsSeen = useMarkNewsSeen(workspace.id);
  const isNew = seen !== null && seen < news;
  const look = useEffectEvent(() => {
    if (document.visibilityState === "visible") {
      markNewsSeen(target, news).catch(() => undefined);
    }
  });
  useEffect(() => {
    if (!isNew) {
      return;
    }
    const onChange = () => {
      look();
    };
    onChange();
    document.addEventListener("visibilitychange", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
    };
  }, [news, isNew, loadedAt]);
  return null;
}

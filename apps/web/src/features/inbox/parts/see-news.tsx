import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";
import { markNewsSeen } from "@/features/inbox/api/mark-seen";
import type { NewsTarget } from "@/features/inbox/api/mark-seen";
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
  const client = useQueryClient();
  const isNew = seen !== null && seen < news;
  const look = useEffectEvent(() => {
    if (document.visibilityState === "visible") {
      markNewsSeen(client, workspace.id, target, news).catch(() => undefined);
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

import { useQuery } from "@tanstack/react-query";
import { Monitor } from "lucide-react";
import { Suspense, use, useEffect, useRef } from "react";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { desktopQuery } from "@/features/computers/api/queries";
import type { Awake } from "@/features/computers/model/desktop";
import { useShell } from "@/hooks/use-shell";
import type { View } from "./computer-context.ts";
import { ComputerContext } from "./computer-context.ts";
import { Picture } from "./picture.ts";
import { OpenDrafts } from "./teaching.tsx";

const statusOf = ({ driver, recording }: Awake) => {
  if (recording) {
    return recording.isOver ? "Your recording waits for Done" : "You are recording a task";
  }
  return driver && (driver.isYou ? "You have control" : driver.name + " has control");
};

export function ComputerPanel({ working = false, ...view }: View & { working?: boolean }) {
  const { workspace } = useShell();
  const panel = use(ComputerContext);
  const { conversationId, reason, agent } = view;
  const open = panel?.current?.conversationId === conversationId;
  const query = useQuery({
    ...desktopQuery(workspace.id, conversationId),
    enabled: !open && !reason,
    refetchInterval: ({ state: { data } }) => {
      if (data?.state === "unavailable") {
        return false;
      }
      const desktop = data?.state === "awake" ? data : null;
      const isBusy = working || desktop?.driver?.isYou || desktop?.recording;
      // A teammate can take control or give it back at any time.
      return isBusy ? 2000 : 5000;
    },
  });
  const button = useRef<HTMLButtonElement>(null);
  const isOpener = open && panel?.current?.reason === reason;
  const wasOpener = useRef(false);
  // Closing the panel brings the focus back here, also to a button that stands for the small picture.
  useEffect(() => {
    if (wasOpener.current && !isOpener && document.activeElement === document.body) {
      button.current?.focus();
    }
    wasOpener.current = isOpener;
  }, [isOpener]);
  const current = query.data;
  if (!panel || (!reason && current?.state === "unavailable")) {
    return null;
  }
  const show = () => panel.open(view);
  const awake = current?.state === "awake" ? current : null;
  const status = awake && statusOf(awake);
  if (
    !reason &&
    !open &&
    working &&
    awake &&
    !status &&
    !query.error &&
    (!awake.isPublic || panel.watched === agent.id)
  ) {
    return (
      <div className="flex items-end gap-3">
        <div className="w-32">
          <Card size="sm">
            <button ref={button} type="button" aria-label="Watch the computer" onClick={show}>
              <AspectRatio ratio={8 / 5} className="pointer-events-none">
                <Suspense fallback={<Spinner />}>
                  <Picture conversationId={conversationId} control={false} small />
                </Suspense>
              </AspectRatio>
            </button>
          </Card>
        </div>
        <OpenDrafts agentId={agent.id} conversationId={conversationId} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button ref={button} size="sm" variant="outline" onClick={show}>
        <Monitor aria-hidden data-icon="inline-start" />
        {reason ? "Open computer" : "Computer"}
      </Button>
      {status && !reason ? (
        <span className="min-w-0 truncate text-muted-foreground" role="status">
          {status}
        </span>
      ) : null}
      {reason ? null : <OpenDrafts agentId={agent.id} conversationId={conversationId} />}
    </div>
  );
}

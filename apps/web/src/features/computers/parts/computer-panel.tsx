import { useQuery } from "@tanstack/react-query";
import { Monitor } from "lucide-react";
import { Suspense, use, useEffect, useRef } from "react";
import type { Ref } from "react";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { desktopQuery } from "@/features/computers/api/queries";
import { describeUse, isWatched } from "@/features/computers/model/desktop";
import { useShell } from "@/hooks/use-shell";
import type { View } from "./computer-context.ts";
import { ComputerContext } from "./computer-context.ts";
import { Picture } from "./picture.ts";
import { OpenDrafts } from "./teaching.tsx";

/** The button that opens the computer beside the chat. It gets the focus back when that closes. */
function useOpener(view: View) {
  const panel = use(ComputerContext);
  const button = useRef<HTMLButtonElement>(null);
  const isOpen = panel?.current?.conversationId === view.conversationId;
  const isOpener = isOpen && panel?.current?.reason === view.reason;
  const wasOpener = useRef(false);
  // The small picture can stand where the button was, and then it gets the focus.
  useEffect(() => {
    if (wasOpener.current && !isOpener && document.activeElement === document.body) {
      button.current?.focus();
    }
    wasOpener.current = isOpener;
  }, [isOpener]);
  return { panel, button, isOpen, open: () => panel?.open(view) };
}

/** With a reason only a button, and without one also what happens on the computer. */
export const ComputerPanel = ({ working = false, ...view }: View & { working?: boolean }) =>
  view.reason ? <OpenComputer {...view} /> : <ComputerUse view={view} working={working} />;

function OpenComputer(view: View) {
  const { panel, button, open } = useOpener(view);
  return panel ? (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <ComputerButton ref={button} label="Open computer" onClick={open} />
    </div>
  ) : null;
}

const ComputerButton = ({
  ref,
  label,
  onClick,
}: {
  ref: Ref<HTMLButtonElement>;
  label: string;
  onClick: () => void;
}) => (
  <Button ref={ref} size="sm" variant="outline" onClick={onClick}>
    <Monitor aria-hidden data-icon="inline-start" />
    {label}
  </Button>
);

function ComputerUse({ view, working }: { view: View; working: boolean }) {
  const { workspace } = useShell();
  const { conversationId, agent } = view;
  const { panel, button, isOpen, open } = useOpener(view);
  const { data: desktop, error } = useQuery({
    ...desktopQuery(workspace.id, conversationId),
    enabled: !isOpen,
    refetchInterval: ({ state: { data } }) => {
      if (data?.state === "unavailable") {
        return false;
      }
      const awake = data?.state === "awake" ? data : null;
      const isBusy = working || awake?.driver?.isYou || awake?.recording;
      // A teammate can take control or give it back at any time.
      return isBusy ? 2000 : 5000;
    },
  });
  if (!panel || desktop?.state === "unavailable") {
    return null;
  }
  const awake = desktop?.state === "awake" ? desktop : null;
  const status = awake && describeUse(awake);
  const drafts = <OpenDrafts agentId={agent.id} conversationId={conversationId} />;
  if (
    !isOpen &&
    working &&
    awake &&
    !status &&
    !error &&
    isWatched(awake, agent.id, panel.watched)
  ) {
    return (
      <div className="flex items-end gap-3">
        <div className="w-32">
          <Card size="sm">
            <button ref={button} type="button" aria-label="Watch the computer" onClick={open}>
              <AspectRatio ratio={8 / 5} className="pointer-events-none">
                <Suspense fallback={<Spinner />}>
                  <Picture conversationId={conversationId} control={false} small />
                </Suspense>
              </AspectRatio>
            </button>
          </Card>
        </div>
        {drafts}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <ComputerButton ref={button} label="Computer" onClick={open} />
      {status ? (
        <span className="min-w-0 truncate text-muted-foreground" role="status">
          {status}
        </span>
      ) : null}
      {drafts}
    </div>
  );
}

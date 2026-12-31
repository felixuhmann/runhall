import { Lock, Monitor, TriangleAlert } from "lucide-react";
import { Suspense, use } from "react";
import type { RefObject } from "react";
import { EmptyState } from "@/components/common/feedback";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { isWatched } from "@/features/computers/model/desktop";
import type { Awake } from "@/features/computers/model/desktop";
import { ComputerContext } from "@/features/computers/parts/computer-context";
import type { Place } from "@/features/computers/parts/computer-context";
import { Picture } from "@/features/computers/parts/picture";
import { Teach } from "@/features/computers/parts/teaching";

/** The picture of the computer, or why it is not shown, and the way to teach a task. */
export function DesktopScreen({
  agent,
  conversationId,
  desktop,
  handBack,
  isCovering,
}: Place & {
  desktop: Awake;
  isCovering: boolean;
  handBack: RefObject<HTMLButtonElement | null>;
}) {
  const { driver, canDrive, isPublic, recording } = desktop;
  const context = use(ComputerContext);
  const control = driver?.isYou === true;
  const teach = (
    <Teach
      agentId={agent.id}
      conversationId={conversationId}
      recording={recording}
      canStart={canDrive && (!driver || control)}
      done={handBack}
    />
  );
  if (driver && !control) {
    return (
      <>
        {teach}
        <EmptyState
          icon={Lock}
          title={driver.name + " is using this computer"}
          body="The screen is private until they hand it back."
        />
      </>
    );
  }
  const isShown = control || isWatched(desktop, agent.id, context?.watched);
  return (
    <>
      {!isShown ? (
        <>
          <p>
            Everyone who uses this agent shares one desktop. They can see tabs from Only me threads
            too.
          </p>
          <div>
            <Button variant="outline" onClick={() => context?.setWatched(agent.id)}>
              <Monitor aria-hidden data-icon="inline-start" />
              Watch the computer
            </Button>
          </div>
        </>
      ) : null}
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="grid min-w-0 grow-3 basis-96 gap-3">{teach}</div>
        {isPublic && canDrive ? (
          <div className="grow basis-72">
            <Alert>
              <TriangleAlert />
              <AlertDescription>This agent’s users share signed-in accounts.</AlertDescription>
            </Alert>
          </div>
        ) : null}
      </div>
      {isShown ? (
        <Suspense fallback={<Spinner />}>
          <Picture
            key={String(control)}
            conversationId={conversationId}
            control={control}
            isCovering={isCovering}
            leave={() => handBack.current?.focus()}
            next={recording ? "Done" : "Hand back"}
          />
        </Suspense>
      ) : null}
    </>
  );
}

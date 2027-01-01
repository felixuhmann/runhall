import { ActionBarPrimitive, AuiIf } from "@assistant-ui/react";
import { Check, Copy, Play, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import { Interruption } from "@/features/chat/components/messages/interruption";
import { isAboutUsage } from "@/features/chat/model/pauses";
import { interruptionOf, mayCostAgain } from "@/features/chat/model/thread-text";
import type { Turn } from "@/features/chat/model/turns";
import { describeUsed } from "@/features/chat/model/work-text";
import { ManageUsage } from "@/features/usage/parts/chat-gpt";

export function Ending({
  turn,
  isLatest,
  hasText,
  resume,
  needsModel,
  leave,
}: {
  turn: Turn;
  isLatest: boolean;
  hasText: boolean;
  resume: (() => void) | undefined;
  needsModel: boolean;
  leave: ReactNode;
}) {
  const used = turn.run.used && describeUsed(turn.run.used);
  const interruption = interruptionOf(turn);
  const [Icon, again] = mayCostAgain(turn.run) ? [RotateCcw, "Try again"] : [Play, "Continue"];
  return (
    <>
      {interruption ? (
        <Interruption
          title={interruption.title}
          actions={
            <>
              {isAboutUsage(turn.run.reason) ? <ManageUsage /> : null}
              {resume ? (
                <Button size="sm" variant="outline" disabled={needsModel} onClick={resume}>
                  <Icon aria-hidden data-icon="inline-start" />
                  {again}
                </Button>
              ) : null}
              {leave}
            </>
          }
        >
          {interruption.text}
          {resume && needsModel ? " Pick a model first." : null}
        </Interruption>
      ) : null}
      <div
        className={`-ml-1.5 flex items-center gap-1.5 text-xs text-muted-foreground transition-opacity ${
          isLatest
            ? ""
            : "opacity-0 group-hover/message:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100"
        }`}
      >
        {hasText ? (
          <ActionBarPrimitive.Copy asChild>
            <IconButton label="Copy the answer">
              <AuiIf condition={({ message }) => message.isCopied}>
                <Check aria-hidden />
              </AuiIf>
              <AuiIf condition={({ message }) => !message.isCopied}>
                <Copy aria-hidden />
              </AuiIf>
            </IconButton>
          </ActionBarPrimitive.Copy>
        ) : null}
        {used ? <span className={hasText ? "" : "pl-1.5"}>{used}</span> : null}
      </div>
    </>
  );
}

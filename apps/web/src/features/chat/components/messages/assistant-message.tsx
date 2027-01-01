import {
  ActionBarPrimitive,
  AuiIf,
  MessagePrimitive,
  useAuiState,
  useSmooth,
} from "@assistant-ui/react";
import { isUnderWay } from "@company/shared";
import { Check, CirclePause, Copy, Laptop, Play, RotateCcw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { SentFiles } from "@/features/chat/components/files";
import { LearnedLine } from "@/features/chat/components/messages/learned";
import { TaskGroup } from "@/features/chat/components/messages/task-group";
import { WorkDone } from "@/features/chat/components/messages/work/work-done";
import { nameFor } from "@/features/chat/model/messages";
import type { Authors, ChatMessage } from "@/features/chat/model/messages";
import { isAboutUsage, pauseText } from "@/features/chat/model/pauses";
import { interruptionOf, mayCostAgain } from "@/features/chat/model/thread-text";
import type { Turn } from "@/features/chat/model/turns";
import { attachedIn } from "@/features/chat/model/work";
import { describeUsed } from "@/features/chat/model/work-text";
import { Markdown } from "@/features/editor/parts/markdown";
import { Requests } from "@/features/requests/parts/request-card";
import { RoutineLines } from "@/features/routines/parts/routine-lines";
import { SuggestionCards } from "@/features/routines/parts/suggestion-card";
import { ManageUsage } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";

/** `message` is absent for the moment between sending and the first news about the answer. */
export function AssistantMessage({
  message,
  activity,
  waitsFor,
  authors,
  isLatest,
  resume,
  needsModel,
  leave,
}: {
  message: Extract<ChatMessage, { role: "assistant" }> | undefined;
  activity: string | undefined;
  /** The name of the computer that it goes on with once that is back. */
  waitsFor: string | undefined;
  /** Who writes in a shared thread. Absent where only one person does. */
  authors: Authors | undefined;
  isLatest: boolean;
  resume: (() => void) | undefined;
  /** It cannot continue before someone picks one. */
  needsModel: boolean;
  /** A way to go on without the computer. */
  leave: ReactNode;
}) {
  const current =
    isLatest && !waitsFor ? (activity ?? (message ? undefined : "Thinking")) : undefined;
  const ending = message?.ending;
  const isFinished = ending !== undefined && !isUnderWay(ending.run.status);
  return (
    <MessagePrimitive.Root className="group/message flex min-w-0 flex-col gap-3">
      {message && message.work.length > 0 ? (
        <WorkDone work={message.work} activity={current} />
      ) : current && !message?.text ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden />
          <span className="shimmer">{current}</span>
        </p>
      ) : null}
      {message ? <TaskGroup work={message.work} /> : null}
      {message ? <RoutineLines work={message.work} /> : null}
      {message ? <Requests work={message.work} /> : null}
      {message?.text ? (
        <section aria-label={isFinished ? "Answer" : undefined}>
          <MessagePrimitive.Parts components={{ Text }} />
        </section>
      ) : null}
      {message ? <SuggestionCards work={message.work} /> : null}
      {message ? <SentFiles files={attachedIn(message.work)} isMine={false} /> : null}
      {message?.continued ? (
        <Interruption title="Paused">
          {pauseText(message.continued.reason)} {nameFor(message.continued.by, authors)} continued.
        </Interruption>
      ) : null}
      {ending?.learned.map((lesson) => (
        <LearnedLine key={lesson.position} lesson={lesson} authors={authors} />
      ))}
      {message && isLatest && waitsFor ? (
        <Interruption icon={Laptop} title={`Waiting for ${waitsFor}`} actions={leave}>
          Work continues automatically when it’s back.
        </Interruption>
      ) : null}
      {ending && isFinished ? (
        <Ending
          turn={ending}
          isLatest={isLatest}
          hasText={message.text !== ""}
          resume={isLatest ? resume : undefined}
          needsModel={needsModel}
          leave={isLatest ? leave : undefined}
        />
      ) : null}
    </MessagePrimitive.Root>
  );
}

/** For a moment, a part of another thread can stand in the place of a text. */
const NO_TEXT = { type: "text", text: "", status: { type: "complete" } } as const;

function Text() {
  const { workspace } = useShell();
  const part = useAuiState(({ part }) =>
    part.type === "text" || part.type === "reasoning" ? part : NO_TEXT,
  );
  const { text } = useSmooth(part, true);
  return <Markdown workspaceId={workspace.id} text={text} />;
}

function Ending({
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

function Interruption({
  icon: Icon = CirclePause,
  title,
  children,
  actions,
}: {
  icon?: LucideIcon;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-dashed px-3 py-2 text-sm">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <div className="flex-1 basis-[min(20rem,calc(100%-2rem))]">
        <p className="font-medium">{title}</p>
        <p className="wrap-anywhere text-muted-foreground empty:hidden">{children}</p>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">{actions}</div>
    </div>
  );
}

import {
  ActionBarPrimitive,
  AuiIf,
  MessagePrimitive,
  useMessagePartText,
  useSmooth,
} from "@assistant-ui/react";
import { isUnderWay } from "@company/shared";
import { Check, CirclePause, Copy, Play } from "lucide-react";
import type { ReactNode } from "react";
import { ManageUsage } from "@/components/chat-gpt";
import { SentFiles } from "@/components/chat/files";
import { LearnedLine } from "@/components/chat/learned";
import { Requests } from "@/components/chat/request-card";
import { TaskGroup } from "@/components/chat/task-group";
import { WorkDone } from "@/components/chat/work-done";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useShell } from "@/hooks/use-shell";
import { attachedIn, interruptionOf, nameFor } from "@/lib/conversations";
import type { Authors, ChatMessage, Turn } from "@/lib/conversations";
import { describeUsed, isAboutUsage, pauseText } from "@/lib/messages";

/** `message` is absent for the moment between sending and the first news about the answer. */
export function AssistantMessage({
  message,
  activity,
  authors,
  isLatest,
  resume,
}: {
  message: Extract<ChatMessage, { role: "assistant" }> | undefined;
  activity: string | undefined;
  /** Who writes in a shared thread. Absent where only one person does. */
  authors: Authors | undefined;
  isLatest: boolean;
  resume: (() => void) | undefined;
}) {
  const current = isLatest ? (activity ?? (message ? undefined : "Thinking")) : undefined;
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
      {message ? <Requests work={message.work} /> : null}
      {message?.text ? (
        <section aria-label={isFinished ? "Answer" : undefined}>
          <MessagePrimitive.Parts components={{ Text }} />
        </section>
      ) : null}
      {message ? <SentFiles files={attachedIn(message.work)} isMine={false} /> : null}
      {message?.continued ? (
        <Interruption title="Paused">
          {pauseText(message.continued.reason)} {nameFor(message.continued.by, authors)} continued.
        </Interruption>
      ) : null}
      {ending?.learned.map((lesson) => (
        <LearnedLine key={lesson.position} lesson={lesson} authors={authors} />
      ))}
      {ending && isFinished ? (
        <Ending
          turn={ending}
          isLatest={isLatest}
          hasText={message.text !== ""}
          resume={isLatest ? resume : undefined}
        />
      ) : null}
    </MessagePrimitive.Root>
  );
}

function Text() {
  const { workspace } = useShell();
  const { text } = useSmooth(useMessagePartText(), true);
  return <Markdown workspaceId={workspace.id} text={text} />;
}

function Ending({
  turn,
  isLatest,
  hasText,
  resume,
}: {
  turn: Turn;
  isLatest: boolean;
  hasText: boolean;
  resume: (() => void) | undefined;
}) {
  const used = turn.run.used && describeUsed(turn.run.used);
  const interruption = interruptionOf(turn);
  return (
    <>
      {interruption ? (
        <Interruption
          title={interruption.title}
          resume={resume}
          usage={isAboutUsage(turn.run.reason) ? <ManageUsage /> : null}
        >
          {interruption.text}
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
            <Button variant="ghost" size="icon-sm" aria-label="Copy the answer">
              <AuiIf condition={({ message }) => message.isCopied}>
                <Check aria-hidden />
              </AuiIf>
              <AuiIf condition={({ message }) => !message.isCopied}>
                <Copy aria-hidden />
              </AuiIf>
            </Button>
          </ActionBarPrimitive.Copy>
        ) : null}
        {used ? <span className={hasText ? "" : "pl-1.5"}>{used}</span> : null}
      </div>
    </>
  );
}

function Interruption({
  title,
  children,
  resume,
  usage,
}: {
  title: string;
  children: ReactNode;
  resume?: (() => void) | undefined;
  usage?: ReactNode;
}) {
  return (
    <div className="flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-dashed px-3 py-2 text-sm">
      <CirclePause aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <div className={`min-w-0 flex-1 ${usage ? "basis-60" : ""}`}>
        <p className="font-medium">{title}</p>
        <p className="wrap-anywhere text-muted-foreground empty:hidden">{children}</p>
      </div>
      {usage}
      {resume ? (
        <Button size="sm" variant="outline" onClick={resume}>
          <Play aria-hidden data-icon="inline-start" />
          Continue
        </Button>
      ) : null}
    </div>
  );
}

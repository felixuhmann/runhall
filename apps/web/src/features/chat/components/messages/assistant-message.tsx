import { MessagePrimitive, useAuiState, useSmooth } from "@assistant-ui/react";
import { isUnderWay } from "@company/shared";
import { Laptop } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { SentFiles } from "@/features/chat/components/files";
import { Ending } from "@/features/chat/components/messages/ending";
import { Interruption } from "@/features/chat/components/messages/interruption";
import { LearnedLine } from "@/features/chat/components/messages/learned";
import { TaskGroup } from "@/features/chat/components/messages/task-group";
import { WorkDone } from "@/features/chat/components/messages/work/work-done";
import { nameFor } from "@/features/chat/model/messages";
import type { Authors, ChatMessage } from "@/features/chat/model/messages";
import { pauseText } from "@/features/chat/model/pauses";
import { attachedIn } from "@/features/chat/model/work";
import { Markdown } from "@/features/editor/parts/markdown";
import { Requests } from "@/features/requests/parts/request-card";
import { RoutineLines } from "@/features/routines/parts/routine-lines";
import { SuggestionCards } from "@/features/routines/parts/suggestion-card";
import { useShell } from "@/hooks/use-shell";

type Answer = Extract<ChatMessage, { role: "assistant" }>;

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
  message: Answer | undefined;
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
  const now = activity ?? (message ? undefined : "Thinking");
  return (
    <MessagePrimitive.Root className="group/message flex min-w-0 flex-col gap-3">
      <Progress message={message} activity={isLatest && !waitsFor ? now : undefined} />
      {message ? (
        <Said
          message={message}
          waitsFor={waitsFor}
          authors={authors}
          isLatest={isLatest}
          resume={resume}
          needsModel={needsModel}
          leave={leave}
        />
      ) : null}
    </MessagePrimitive.Root>
  );
}

/** What was done for the answer, and what happens right now. */
function Progress({
  message,
  activity,
}: {
  message: Answer | undefined;
  activity: string | undefined;
}) {
  if (message && message.work.length > 0) {
    return <WorkDone work={message.work} activity={activity} />;
  }
  return activity && !message?.text ? (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Spinner aria-hidden />
      <span className="shimmer">{activity}</span>
    </p>
  ) : null;
}

/** The answer with what came of the work, and how it ended. */
function Said({
  message: { work, text, continued, ending },
  waitsFor,
  authors,
  isLatest,
  resume,
  needsModel,
  leave,
}: Omit<ComponentProps<typeof AssistantMessage>, "message" | "activity"> & { message: Answer }) {
  const isFinished = ending !== undefined && !isUnderWay(ending.run.status);
  return (
    <>
      <TaskGroup work={work} />
      <RoutineLines work={work} />
      <Requests work={work} />
      {text ? (
        <section aria-label={isFinished ? "Answer" : undefined}>
          <MessagePrimitive.Parts components={{ Text }} />
        </section>
      ) : null}
      <SuggestionCards work={work} />
      <SentFiles files={attachedIn(work)} isMine={false} />
      {continued ? (
        <Interruption title="Paused">
          {pauseText(continued.reason)} {nameFor(continued.by, authors)} continued.
        </Interruption>
      ) : null}
      {ending?.learned.map((lesson) => (
        <LearnedLine key={lesson.position} lesson={lesson} authors={authors} />
      ))}
      {isLatest && waitsFor ? (
        <Interruption icon={Laptop} title={`Waiting for ${waitsFor}`} actions={leave}>
          Work continues automatically when it’s back.
        </Interruption>
      ) : null}
      {ending && isFinished ? (
        <Ending
          turn={ending}
          isLatest={isLatest}
          hasText={text !== ""}
          resume={isLatest ? resume : undefined}
          needsModel={needsModel}
          leave={isLatest ? leave : undefined}
        />
      ) : null}
    </>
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

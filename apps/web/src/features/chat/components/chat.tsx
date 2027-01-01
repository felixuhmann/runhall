import { AssistantRuntimeProvider, AuiIf, ThreadPrimitive } from "@assistant-ui/react";
import { ArrowDown } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ComponentProps, ReactNode } from "react";
import { ErrorText } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { Composer } from "@/features/chat/components/composer/composer";
import { MessageList } from "@/features/chat/components/messages/message-list";
import { useWriting } from "@/features/chat/hooks/use-writing";
import type { Writing } from "@/features/chat/hooks/use-writing";
import type { Authors, ChatMessage } from "@/features/chat/model/messages";
import { showCard } from "@/features/requests/model/requests";

interface ChatProps {
  messages: Array<ChatMessage>;
  /** What happens right now. Absent when nothing does. */
  activity: string | undefined;
  /** The name of the computer that the work waits for. */
  waitsFor?: string | undefined;
  /** How it ended, for people who do not see the screen. */
  ending?: string | undefined;
  /** Stands above the composer while there are no messages, and `below` under it. */
  welcome?: ReactNode;
  below?: ReactNode;
  /** Who wrote in a thread that several people share. Absent where only one person writes. */
  authors?: Authors | undefined;
  composer: Pick<
    ComponentProps<typeof Composer>,
    "agentId" | "shared" | "placeholder" | "model" | "plan" | "audience"
  >;
  /** Says that a card waits for a person. */
  waiting?: ReactNode;
  isPublic: boolean;
  error?: ReactNode;
  send: Writing["send"];
  stop?: Writing["stop"];
  /** Continues a paused run without a message. */
  resume?: (() => void) | undefined;
  /** It cannot continue before someone picks one. */
  needsModel?: boolean;
  /** A way to go on without the computer that the work needs. */
  leave?: ReactNode;
}

/** The thread and its composer. `send` can be used during the work too. */
export function Chat({
  messages,
  activity,
  waitsFor,
  ending,
  welcome,
  below,
  authors,
  composer,
  waiting,
  isPublic,
  error,
  send,
  stop,
  resume,
  needsModel = false,
  leave,
}: ChatProps) {
  const isWorking = activity !== undefined;
  const { agentId, shared } = composer;
  const { runtime, shown, isSending, problem, submit, box } = useWriting({
    messages,
    isWorking,
    agentId,
    shared,
    isPublic,
    send,
    stop,
  });
  const isEmpty = shown.length === 0;
  const latestQuestion = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showCard(window.location.hash.slice(1))) {
      latestQuestion.current?.scrollIntoView();
    }
  }, []);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root className="flex h-full min-h-0 flex-col text-[15px] leading-[1.7]">
        <ThreadPrimitive.Viewport
          turnAnchor="top"
          // It opens at the latest question instead.
          scrollToBottomOnInitialize={false}
          className="relative flex flex-1 flex-col overflow-y-auto overscroll-contain px-4 md:px-8"
        >
          <div
            className={`mx-auto flex w-full max-w-3xl flex-1 flex-col ${isEmpty ? "justify-center pb-[12vh]" : "pt-6"}`}
          >
            {isEmpty ? (
              welcome
            ) : (
              <MessageList
                messages={messages}
                shown={shown}
                latestQuestion={latestQuestion}
                activity={activity}
                waitsFor={waitsFor}
                authors={authors}
                resume={resume}
                needsModel={needsModel}
                leave={leave}
              />
            )}
            <ThreadPrimitive.ViewportFooter
              className={
                isEmpty
                  ? "flex flex-col gap-3"
                  : "sticky bottom-0 mt-auto flex flex-col gap-3 bg-background pb-4 md:pb-6"
              }
            >
              <ToTheEnd />
              {waiting}
              {problem ? <ErrorText>{problem}</ErrorText> : error}
              <Composer
                {...composer}
                {...box}
                sendFiles={() => void submit("")}
                isWorking={isWorking}
                // The first message opens a thread, and what is written here would not come along.
                isLocked={messages.length === 0 && isSending}
              />
            </ThreadPrimitive.ViewportFooter>
            {isEmpty ? below : null}
          </div>
        </ThreadPrimitive.Viewport>
        <p role="status" className="sr-only">
          {activity ?? ending}
        </p>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

const ToTheEnd = () => (
  <AuiIf condition={({ thread }) => thread.messages.length > 0}>
    <ThreadPrimitive.ScrollToBottom asChild>
      <IconButton
        variant="outline"
        size="icon"
        label="Go to the end"
        className="absolute -top-12 self-center rounded-full bg-background shadow-sm disabled:invisible"
      >
        <ArrowDown aria-hidden />
      </IconButton>
    </ThreadPrimitive.ScrollToBottom>
  </AuiIf>
);

import { ThreadPrimitive } from "@assistant-ui/react";
import type { ComponentProps, RefObject } from "react";
import { AssistantMessage } from "@/features/chat/components/messages/assistant-message";
import { UserMessage } from "@/features/chat/components/messages/user-message";
import { latestAnswer } from "@/features/chat/model/messages";
import type { ChatMessage } from "@/features/chat/model/messages";

/** The messages of a thread. The rest is what its latest answer says and offers. */
export const MessageList = ({
  messages,
  shown,
  latestQuestion,
  ...answer
}: {
  messages: Array<ChatMessage>;
  /** Those and the one that is being sent. */
  shown: Array<ChatMessage>;
  latestQuestion: RefObject<HTMLDivElement | null>;
} & Omit<ComponentProps<typeof AssistantMessage>, "message" | "isLatest">) => (
  <div className="flex flex-col gap-6 pb-10">
    <ThreadPrimitive.Messages>
      {({ message }) => {
        const own = shown.find(({ id }) => id === message.id);
        if (own?.role === "user") {
          const isLatest = own === shown.findLast(({ role }) => role === "user");
          return (
            <UserMessage
              message={own}
              authors={answer.authors}
              ref={isLatest ? latestQuestion : undefined}
            />
          );
        }
        return (
          <AssistantMessage
            {...answer}
            message={own}
            isLatest={own === undefined || own === latestAnswer(messages)}
          />
        );
      }}
    </ThreadPrimitive.Messages>
  </div>
);

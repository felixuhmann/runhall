import {
  AssistantRuntimeProvider,
  AuiIf,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import type { AppendMessage, ThreadMessageLike } from "@assistant-ui/react";
import { messageText } from "@company/shared";
import type { Conversation, MentionChoice, SayInput } from "@company/shared";
import { ArrowDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { ErrorText } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { Composer } from "@/features/chat/components/composer/composer";
import { AssistantMessage } from "@/features/chat/components/messages/assistant-message";
import { UserMessage } from "@/features/chat/components/messages/user-message";
import { useUploads } from "@/features/chat/hooks/use-uploads";
import { isFor } from "@/features/chat/model/mentions";
import { latestAnswer } from "@/features/chat/model/messages";
import type { Authors, ChatMessage } from "@/features/chat/model/messages";
import { showCard } from "@/features/requests/model/requests";
import { namesIn, startedIn } from "@/features/skills/model/typing";
import { useStartable } from "@/features/skills/parts/use-startable";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** Who wrote in a thread that several people share. Absent where only one person writes. */
const toThreadMessage = ({ id, role, text }: ChatMessage): ThreadMessageLike => ({
  id,
  role,
  content: text,
});

const textOf = ({ content }: AppendMessage) =>
  content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");

/**
 * The thread and its composer. `send` can be used during the work too. When it fails, the text and the
 * files go back to where they were.
 */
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
}: {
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
  authors?: Authors | undefined;
  composer: Pick<
    ComponentProps<typeof Composer>,
    "agentId" | "shared" | "placeholder" | "model" | "plan" | "audience"
  >;
  /** Says that a card waits for a person. */
  waiting?: ReactNode;
  /** With a public agent, a message can start none of the person's own skills. */
  isPublic: boolean;
  error?: ReactNode;
  /** `files` and `skills` are the IDs of those that go with the text. */
  send: (words: Omit<SayInput, "id" | "model"> & { text: string }) => Promise<Conversation>;
  stop?: () => Promise<Conversation>;
  /** Continues a paused run without a message. */
  resume?: (() => void) | undefined;
  /** It cannot continue before someone picks one. */
  needsModel?: boolean;
  /** A way to go on without the computer that the work needs. */
  leave?: ReactNode;
}) {
  const [choice, choose] = useState<MentionChoice>();
  const { workspace } = useShell();
  const uploads = useUploads(workspace.id);
  const [sending, setSending] = useState<Pick<ChatMessage & { role: "user" }, "text" | "files">>();
  const [problem, setProblem] = useState<string>();
  const { latest, ...offer } = useStartable(workspace.id, composer.agentId, isPublic);
  const [picked] = useState(() => new Map<string, string>());
  const shown: Array<ChatMessage> =
    sending === undefined ? messages : [...messages, { id: "sending", role: "user", ...sending }];
  const explained = (failure: unknown) => {
    setProblem(explain(failure));
    throw failure;
  };
  const submit = async (text: string) => {
    const { files } = uploads;
    const refused = messageText.safeParse(text).error?.issues[0]?.message;
    setProblem(refused);
    // What someone writes meanwhile chooses for itself.
    const chosen = new Map(picked);
    picked.clear();
    const canSend = uploads.areReady() && !refused;
    const restoreFiles = canSend ? uploads.take() : undefined;
    try {
      if (!canSend) {
        throw new Error("Not sent");
      }
      setSending({ text, files });
      const known = namesIn(text).length > 0 ? await latest().catch(explained) : [];
      await send({
        text,
        files: files.map(({ id }) => id),
        skills: startedIn(text, known, chosen),
        mention:
          choice && isFor(text, choice, composer.shared)
            ? { id: choice.id, kind: choice.kind }
            : undefined,
      });
      // Someone may have picked another for their next message meanwhile.
      choose((now) => (now === choice ? undefined : now));
    } catch (error_) {
      restoreFiles?.();
      if (codeOf(error_) !== "skill_gone") {
        chosen.forEach((id, name) => picked.set(name, id));
      }
      const { composer: box } = runtime.thread;
      box.setText([text, box.getState().text].filter(Boolean).join("\n"));
    } finally {
      setSending(undefined);
      if (canSend && messages.length === 0) {
        // It may still say that the box is locked.
        uploads.refuse(null);
      }
    }
  };
  const onNew = (message: AppendMessage) => submit(textOf(message).trim());
  const runtime = useExternalStoreRuntime<ChatMessage>({
    messages: shown,
    convertMessage: toThreadMessage,
    isRunning: activity !== undefined || sending !== undefined,
    onNew,
    onCancel:
      stop &&
      (async () => {
        await stop();
      }),
    // Lets people write during the work. The server decides what a message does then.
    queue: {
      items: [],
      steerItems: [],
      enqueue: (message) => void onNew(message),
      steer: (message) => void onNew(message),
      move: () => {},
      edit: () => {},
      remove: () => {},
    },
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
              <div className="flex flex-col gap-6 pb-10">
                <ThreadPrimitive.Messages>
                  {({ message }) => {
                    const own = shown.find(({ id }) => id === message.id);
                    if (own?.role === "user") {
                      const isLatest = own === shown.findLast(({ role }) => role === "user");
                      return (
                        <UserMessage
                          message={own}
                          authors={authors}
                          ref={isLatest ? latestQuestion : undefined}
                        />
                      );
                    }
                    return (
                      <AssistantMessage
                        message={own}
                        isLatest={own === undefined || own === latestAnswer(messages)}
                        activity={activity}
                        waitsFor={waitsFor}
                        authors={authors}
                        resume={resume}
                        needsModel={needsModel}
                        leave={leave}
                      />
                    );
                  }}
                </ThreadPrimitive.Messages>
              </div>
            )}
            <ThreadPrimitive.ViewportFooter
              className={
                isEmpty
                  ? "flex flex-col gap-3"
                  : "sticky bottom-0 mt-auto flex flex-col gap-3 bg-background pb-4 md:pb-6"
              }
            >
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
              {waiting}
              {(uploads.problem ?? problem) ? (
                <ErrorText>{uploads.problem ?? problem}</ErrorText>
              ) : (
                error
              )}
              <Composer
                {...composer}
                choice={choice}
                choose={choose}
                offer={{ ...offer, picked }}
                uploads={uploads}
                sendFiles={() => void submit("")}
                isWorking={activity !== undefined}
                // The first message opens a thread, and what is written here would not come along.
                isLocked={messages.length === 0 && sending !== undefined}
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

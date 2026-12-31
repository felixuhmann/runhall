import {
  AssistantRuntimeProvider,
  AuiIf,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import type { AppendMessage, ThreadMessageLike } from "@assistant-ui/react";
import { messageText } from "@company/shared";
import type { Conversation, MentionChoice, SayInput } from "@company/shared";
import {
  ArrowDown,
  Blocks,
  Check,
  CirclePause,
  MessageCircleQuestion,
  Server,
  X,
} from "lucide-react";
import { use, useEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode, Ref } from "react";
import { Link } from "react-router";
import { ErrorText } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { Composer } from "@/features/chat/components/composer/composer";
import { SentFiles } from "@/features/chat/components/files";
import { History } from "@/features/chat/components/history";
import { AssistantMessage } from "@/features/chat/components/messages/assistant-message";
import { RunBegan } from "@/features/chat/components/messages/run-began";
import { useUploads } from "@/features/chat/hooks/use-uploads";
import { isFor } from "@/features/chat/model/mentions";
import { latestAnswer } from "@/features/chat/model/messages";
import type { Authors, ChatMessage } from "@/features/chat/model/messages";
import type { Started } from "@/features/chat/model/turns";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { targetOf } from "@/features/editor/model/live-links";
import { LiveLink } from "@/features/editor/parts/live-link";
import { showCard } from "@/features/requests/model/requests";
import { skillPath } from "@/features/skills/model/address";
import { namesIn, startedIn } from "@/features/skills/model/typing";
import { useStartable } from "@/features/skills/parts/use-startable";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatNames } from "@/lib/format/names";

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

/** The version stays, also when the skill has changed since. */
function StartedSkill({ skill: { id, name, version } }: { skill: Started }) {
  const { workspace } = useShell();
  return (
    <Link
      to={skillPath(workspace.id, id)}
      className="flex max-w-[85%] items-center gap-1.5 rounded-sm px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Blocks aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">
        Started {name}, version {version}
      </span>
    </Link>
  );
}

/**
 * Where others write too, the name of its author stands above it, and only the reader's own is on
 * the right.
 */
function UserMessage({
  message: { text, by, for: person, to, results, company, history, began, files, skills },
  authors,
  ref,
}: {
  message: Extract<ChatMessage, { role: "user" }>;
  authors: Authors | undefined;
  ref: Ref<HTMLDivElement> | undefined;
}) {
  if (results) {
    return <Results results={results} />;
  }
  if (company) {
    return (
      <MessagePrimitive.Root className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
        <Server aria-hidden className="size-3.5 shrink-0" />
        <p className="min-w-0 wrap-anywhere">You continued on the company server with {company}.</p>
      </MessagePrimitive.Root>
    );
  }
  if (began) {
    return <RunBegan began={began} ref={ref} />;
  }
  if (history) {
    return <History history={history} names={authors?.names ?? {}} ref={ref} />;
  }
  const isMine = !authors || by === undefined || by === authors.me;
  const author = authors && (by === undefined ? authors.names[authors.me] : authors.names[by]);
  const name = person
    ? `${author ?? "Someone"}, working for ${authors?.names[person] ?? "someone"}`
    : author;
  const isNote = to !== undefined;
  const readers = formatNames((to ?? []).flatMap((id) => authors?.names[id] ?? []));
  const receivers = person ? "" : ` to ${readers || "a teammate"}`;
  const note = `${name ?? "You"}${receivers} · starts no work`;
  return (
    <MessagePrimitive.Root
      ref={ref}
      className={`flex scroll-mt-6 flex-col gap-1 ${isMine ? "items-end" : "items-start"}`}
    >
      {name || isNote ? (
        <p className="px-2 text-xs wrap-anywhere text-muted-foreground">{isNote ? note : name}</p>
      ) : null}
      {text === "" ? null : (
        <div
          className={`max-w-[85%] rounded-[22px] px-[18px] py-2.5 leading-relaxed wrap-anywhere whitespace-pre-wrap sm:max-w-[70%] ${isNote ? "border border-dashed" : "bg-muted"}`}
        >
          <Written text={text} />
        </div>
      )}
      <SentFiles files={files ?? []} isMine={isMine} />
      {skills?.map((skill) => (
        <StartedSkill key={skill.id} skill={skill} />
      ))}
    </MessagePrimitive.Root>
  );
}

const LINK = /(<(?:issue|page|company|contact|deal|routine):[^\s<>]+>)/u;

/** What a person wrote. In a comment that came here, each issue, page, customer and routine is a link with its name. */
function Written({ text }: { text: string }) {
  const { workspace } = useShell();
  return text.split(LINK).map((part, index) => {
    const target = LINK.test(part) ? targetOf(part.slice(1, -1)) : undefined;
    return target ? (
      <LiveLink
        key={`${index} ${part}`}
        workspaceId={workspace.id}
        target={target}
        className="underline"
      />
    ) : (
      part
    );
  });
}

const STANDS = {
  complete: "",
  stopped: " · stopped",
  asks: " · asks a question",
  undecided: " · waits for a decision",
  paused: " · Paused",
};

/** Why the agent speaks again: its tasks are back with results or with a question. */
function Results({
  results: { done, waiting },
}: {
  results: NonNullable<Extract<ChatMessage, { role: "user" }>["results"]>;
}) {
  const tasks = use(TaskContext)?.conversation.tasks ?? [];
  const rows = [...done, ...waiting].map((it) => ({
    ...it,
    task: tasks.find(({ id }) => id === it.taskId),
  }));
  const title = done.length > 0 ? "Results came back" : "A question came back";
  return (
    <MessagePrimitive.Root className="flex flex-col items-start gap-1">
      <p className="px-2 text-xs text-muted-foreground">{title}</p>
      <ul
        aria-label={title}
        className="flex max-w-[85%] flex-col gap-1 rounded-[22px] border px-[18px] py-2.5 text-sm sm:max-w-[70%]"
      >
        {rows.map(({ taskId, state, task }) => {
          const Icon =
            state === "complete"
              ? Check
              : state === "stopped"
                ? X
                : state === "asks"
                  ? MessageCircleQuestion
                  : CirclePause;
          return (
            <li
              key={taskId}
              className={`flex items-start gap-2 wrap-anywhere ${state === "complete" ? "" : "text-muted-foreground"}`}
            >
              <Icon aria-hidden className="mt-1 size-3.5 shrink-0" />
              <span>
                {task ? `${task.agent.name} · ${task.title}` : "A task"}
                {STANDS[state]}
              </span>
            </li>
          );
        })}
      </ul>
      <SentFiles files={done.flatMap(({ files }) => files)} isMine={false} />
    </MessagePrimitive.Root>
  );
}

import { useExternalStoreRuntime } from "@assistant-ui/react";
import type { AppendMessage, ThreadMessageLike } from "@assistant-ui/react";
import { messageText } from "@company/shared";
import type { Conversation, MentionChoice, SayInput } from "@company/shared";
import { useState } from "react";
import { useUploads } from "@/features/chat/hooks/use-uploads";
import { isFor } from "@/features/chat/model/mentions";
import type { ChatMessage } from "@/features/chat/model/messages";
import { namesIn, startedIn } from "@/features/skills/model/typing";
import { useStartable } from "@/features/skills/parts/use-startable";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export interface Writing {
  messages: Array<ChatMessage>;
  /** Whether work goes on. People can write then too. */
  isWorking: boolean;
  /** Its skills can be started. */
  agentId: string;
  shared: boolean;
  /** With a public agent, a message can start none of the person's own skills. */
  isPublic: boolean;
  /** `files` and `skills` are the IDs of those that go with the text. */
  send: (words: Omit<SayInput, "id" | "model"> & { text: string }) => Promise<Conversation>;
  stop: (() => Promise<Conversation>) | undefined;
}

const toThreadMessage = ({ id, role, text }: ChatMessage): ThreadMessageLike => ({
  id,
  role,
  content: text,
});

const textOf = ({ content }: AppendMessage) =>
  content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");

/** Lets people write during the work. The server decides what a message does then. */
const queueFor = (onNew: (message: AppendMessage) => Promise<void>) => ({
  items: [],
  steerItems: [],
  enqueue: (message: AppendMessage) => void onNew(message),
  steer: (message: AppendMessage) => void onNew(message),
  move: () => {},
  edit: () => {},
  remove: () => {},
});

/**
 * The message that someone writes: whom it is for, and the files and skills that go with it. When
 * sending fails, the text and the files go back to where they were.
 */
export function useWriting({
  messages,
  isWorking,
  agentId,
  shared,
  isPublic,
  send,
  stop,
}: Writing) {
  const [choice, choose] = useState<MentionChoice>();
  const { workspace } = useShell();
  const uploads = useUploads(workspace.id);
  const [sending, setSending] = useState<Pick<ChatMessage & { role: "user" }, "text" | "files">>();
  const [problem, setProblem] = useState<string>();
  const { latest, ...offer } = useStartable(workspace.id, agentId, isPublic);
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
          choice && isFor(text, choice, shared) ? { id: choice.id, kind: choice.kind } : undefined,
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
  const isSending = sending !== undefined;
  const onNew = (message: AppendMessage) => submit(textOf(message).trim());
  const runtime = useExternalStoreRuntime<ChatMessage>({
    messages: shown,
    convertMessage: toThreadMessage,
    isRunning: isWorking || isSending,
    onNew,
    onCancel:
      stop &&
      (async () => {
        await stop();
      }),
    queue: queueFor(onNew),
  });
  return {
    runtime,
    /** The messages with the one that is being sent. */
    shown,
    isSending,
    problem: uploads.problem ?? problem,
    submit,
    /** What the composer shows and changes. */
    box: { choice, choose, offer: { ...offer, picked }, uploads },
  };
}

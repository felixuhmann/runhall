import type { Conversation, Task } from "@company/shared";
import { useState } from "react";
import { Loaded } from "@/components/common/feedback";
import { useReadThread } from "@/features/chat/api/mutations";
import { useTellOthers } from "@/features/chat/api/news";
import { useConversation } from "@/features/chat/api/stream";
import { ContinueOnCompany } from "@/features/chat/components/continue-on-company";
import type { Interrupted } from "@/features/chat/components/continue-on-company";
import { TaskSheet } from "@/features/chat/components/task-sheet";
import { ThreadChat } from "@/features/chat/components/thread-chat";
import { turnsOf } from "@/features/chat/model/turns";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { ComputerSpace } from "@/features/computers/parts/computer-space";
import { ThreadBar } from "@/features/threads/parts/thread-bar";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/refusal";

/** A thread with its bar, its computer and the tasks that open beside it. */
export function Thread({
  conversation,
  isPublic = false,
}: {
  conversation: Conversation;
  /** Whether it is with a public agent, where a thread is shared or only for one person. */
  isPublic?: boolean;
}) {
  const { workspace } = useShell();
  const { id: conversationId } = conversation;
  const [task, setTask] = useState<Task & { from: string }>();
  const [interrupted, setInterrupted] = useState<Interrupted>();
  useTellOthers(workspace.id, conversation);
  useReadThread(workspace.id, conversationId);
  const isTask = conversation.events[0]?.kind === "task";
  const turns = turnsOf(conversation);
  return (
    <TaskContext value={{ conversation, open: (row, from) => setTask({ ...row, from }) }}>
      <div className="flex h-full min-h-0 flex-col">
        {isTask ? null : <ThreadBar conversationId={conversationId} began={turns[0]?.began} />}
        <ComputerSpace>
          <ThreadChat
            conversation={conversation}
            turns={turns}
            isPublic={isPublic}
            onLeave={setInterrupted}
          />
        </ComputerSpace>
      </div>
      {interrupted ? (
        <ContinueOnCompany
          conversation={conversation}
          interrupted={interrupted}
          request={turns.findLast(({ question }) => question !== undefined)?.question}
          onClose={() => {
            setInterrupted(undefined);
          }}
        />
      ) : null}
      <TaskSheet
        task={task}
        onClose={() => {
          setTask(undefined);
        }}
      >
        {task?.conversationId ? <TaskThread key={task.id} id={task.conversationId} /> : null}
      </TaskSheet>
    </TaskContext>
  );
}

function TaskThread({ id }: { id: string }) {
  const { workspace } = useShell();
  const query = useConversation(workspace.id, id);
  // Its agent reads with roles that this person does not have.
  if (codeOf(query.error) === "not_found") {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        You cannot open this task. Its agent reads pages that you cannot read. Ask someone who can
        open it to pick a model if it needs one.
      </p>
    );
  }
  return (
    <Loaded query={query}>
      {(conversation) => <Thread conversation={conversation} isPublic />}
    </Loaded>
  );
}

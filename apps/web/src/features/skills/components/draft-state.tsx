import type { DraftProblem, Recording } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Laptop, RotateCcw } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Spinner } from "@/components/ui/spinner";
import { conversationQuery } from "@/features/chat/api/queries";
import { isAboutUsage } from "@/features/chat/model/pauses";
import { devicesQuery } from "@/features/devices/api/queries";
import { useRetryDraft } from "@/features/skills/api/drafts";
import { DraftButtons, DiscardDraft } from "@/features/skills/components/draft-buttons";
import { DraftForm } from "@/features/skills/components/draft-form";
import { DraftQuestion } from "@/features/skills/components/draft-question";
import { explainDraft } from "@/features/skills/model/wording";
import { ManageUsage } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function DraftState({
  recording,
  thread,
  isPrivate,
}: {
  recording: Recording;
  thread: string;
  isPrivate: boolean;
}) {
  const { draft } = recording;
  switch (draft.state) {
    case "writing":
      return (
        <>
          <Writing conversationId={recording.conversationId} />
          <DraftButtons>
            <DiscardDraft recording={recording} thread={thread} />
          </DraftButtons>
        </>
      );
    case "failed":
      return <Failed recording={recording} problem={draft.problem} thread={thread} />;
    case "asking":
      return <DraftQuestion recording={recording} question={draft.question} thread={thread} />;
    case "ready":
      return (
        <DraftForm
          key={recording.id}
          recording={recording}
          draft={draft}
          thread={thread}
          isPrivate={isPrivate}
        />
      );
  }
}

/** The draft is written where its thread runs, so it waits for that computer too. */
function Writing({ conversationId }: { conversationId: string }) {
  const { workspace } = useShell();
  const { data: thread } = useQuery(conversationQuery(workspace.id, conversationId));
  const deviceId = thread?.model && "deviceId" in thread.model ? thread.model.deviceId : null;
  const { data } = useQuery({ ...devicesQuery(workspace.id), enabled: deviceId !== null });
  const device = data?.devices.find(({ id }) => id === deviceId);
  return (
    <p role="status" className="flex items-center gap-2 wrap-anywhere">
      {device && !device.isOnline ? (
        <>
          <Laptop aria-hidden className="size-4 shrink-0" />
          Waiting for {device.name}
        </>
      ) : (
        <>
          <Spinner aria-hidden />
          Writing a draft from what you did…
        </>
      )}
    </p>
  );
}

function Failed({
  recording,
  problem,
  thread,
}: {
  recording: Recording;
  problem: DraftProblem;
  thread: string;
}) {
  const { workspace } = useShell();
  const retry = useRetryDraft(workspace.id, recording.id);
  return (
    <>
      <ErrorText>{retry.error ? explain(retry.error) : explainDraft(problem)}</ErrorText>
      <DraftButtons>
        <PendingButton
          icon={RotateCcw}
          pending={retry.isPending}
          onClick={() => {
            retry.mutate();
          }}
        >
          Try again
        </PendingButton>
        {isAboutUsage(problem) ? <ManageUsage /> : null}
        <DiscardDraft recording={recording} thread={thread} />
      </DraftButtons>
    </>
  );
}

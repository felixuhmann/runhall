import { ANSWER_LENGTH, answerDraftInput } from "@company/shared";
import type { Recording } from "@company/shared";
import { Send, SkipForward } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Textarea } from "@/components/ui/textarea";
import { useAnswerDraft } from "@/features/skills/api/drafts";
import { DraftButtons, DiscardDraft } from "@/features/skills/components/draft-buttons";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function DraftQuestion({
  recording,
  question,
  thread,
}: {
  recording: Recording;
  question: string;
  thread: string;
}) {
  const { workspace } = useShell();
  const [answer, setAnswer] = useState("");
  const [problem, setProblem] = useState<string>();
  const change = useAnswerDraft(workspace.id, recording.id);
  const guard = useFormDraft(answer.trim() !== "", answer);
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const checked = answerDraftInput.safeParse({ answer });
        const issue = checked.data?.answer === "" ? "Write an answer, or skip it." : undefined;
        setProblem(checked.error?.issues[0]?.message ?? issue);
        if (checked.data?.answer) {
          change.mutate(checked.data);
        } else {
          event.currentTarget.querySelector("textarea")?.focus();
        }
      }}
    >
      <LeaveGuard draft={guard} />
      <FormField
        label={question}
        hint={`Leave out passwords and codes. Up to ${ANSWER_LENGTH.toLocaleString("en")} characters.`}
        error={problem}
      >
        {(control) => (
          <Textarea
            {...control}
            value={answer}
            readOnly={change.isPending}
            onChange={({ target: { value } }) => {
              setProblem(undefined);
              setAnswer(value);
            }}
          />
        )}
      </FormField>
      {change.error ? <ErrorText>{explain(change.error)}</ErrorText> : null}
      <DraftButtons>
        <PendingButton
          icon={Send}
          type="submit"
          pending={change.isPending && change.variables.answer !== ""}
          disabled={change.isPending}
        >
          Answer
        </PendingButton>
        <PendingButton
          icon={SkipForward}
          type="button"
          variant="outline"
          pending={change.isPending && change.variables.answer === ""}
          disabled={change.isPending}
          onClick={() => {
            change.mutate({ answer: "" });
          }}
        >
          Skip
        </PendingButton>
        <DiscardDraft
          recording={recording}
          thread={thread}
          onDone={() => {
            guard.set(false);
          }}
        />
      </DraftButtons>
    </form>
  );
}

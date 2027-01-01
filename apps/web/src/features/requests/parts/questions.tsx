import type { RequestContent } from "@company/shared";
import { ArrowLeft, ArrowRight, Send } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import { choiceOf, currentAnswer, isComplete, withAnswer } from "@/features/requests/model/answers";
import type { AnswerDraft } from "@/features/requests/model/answers";
import { Choices, OwnAnswer } from "@/features/requests/parts/answer-fields";

type Asked = Extract<RequestContent, { kind: "questions" }>["questions"];

/** One question at a time. A single one is sent with the choice, several with Send. */
export function Questions({
  questions,
  draft,
  setDraft,
  isSending,
  send,
}: {
  questions: Asked;
  draft: AnswerDraft;
  setDraft: (draft: AnswerDraft) => void;
  isSending: boolean;
  send: (answers: Array<string>) => void;
}) {
  const { at, answers } = draft;
  const count = questions.length;
  const name = useId();
  const box = useFocusOnNext(at);
  const current = questions[at];
  if (!current) {
    return null;
  }
  const { question, choices } = current;
  const answer = currentAnswer(draft);
  const isLast = at === count - 1;
  const isMissing = !isComplete(draft, count);
  const choose = (choice: string) => {
    if (isSending) {
      return;
    }
    if (count === 1) {
      send([choice]);
      return;
    }
    const next = withAnswer(draft, { text: choice, isOwn: false }, count);
    setDraft({ ...next, at: isLast ? at : at + 1 });
  };
  const goOn = () => {
    if (isSending || !answer.text.trim()) {
      return;
    }
    if (!isLast) {
      setDraft({ at: at + 1, answers });
    } else if (!isMissing) {
      send(answers.map(({ text }) => text.trim()));
    }
  };
  return (
    <div
      ref={box}
      role="group"
      aria-labelledby={name}
      tabIndex={-1}
      className="grid gap-3 outline-none"
      onKeyDown={(event) => {
        const choice = choiceOf(event, choices);
        if (choice !== undefined) {
          event.preventDefault();
          choose(choice);
        }
      }}
    >
      <p id={name} className="font-medium wrap-anywhere whitespace-pre-wrap">
        {count > 1 ? <Place at={at} count={count} /> : null}
        {question}
      </p>
      {choices.length > 0 ? (
        <Choices
          choices={choices}
          chosen={answer.isOwn ? null : answer.text}
          canStay={count > 1}
          isSending={isSending}
          choose={choose}
        />
      ) : null}
      <OwnAnswer
        hasChoices={choices.length > 0}
        text={answer.isOwn ? answer.text : ""}
        setText={(text) => {
          setDraft(withAnswer(draft, { text, isOwn: true }, count));
        }}
        isSending={isSending}
        onEnter={goOn}
      />
      <Steps
        at={at}
        count={count}
        isSending={isSending}
        isAnswered={answer.text.trim() !== ""}
        isMissing={isMissing}
        goBack={() => {
          setDraft({ at: at - 1, answers });
        }}
        goOn={goOn}
      />
    </div>
  );
}

/** For the box of the questions. The next one is read out, and its keys work at once. */
function useFocusOnNext(at: number) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef(at);
  useEffect(() => {
    if (shown.current !== at) {
      shown.current = at;
      box.current?.focus();
    }
  }, [at]);
  return box;
}

const Place = ({ at, count }: { at: number; count: number }) => (
  <span className="block text-xs font-normal text-muted-foreground">
    Question {at + 1} of {count}
  </span>
);

/** Back, and Next or Send. */
const Steps = ({
  at,
  count,
  isSending,
  isAnswered,
  isMissing,
  goBack,
  goOn,
}: {
  at: number;
  count: number;
  isSending: boolean;
  /** Whether this question has an answer. */
  isAnswered: boolean;
  /** Whether any question has none yet. */
  isMissing: boolean;
  goBack: () => void;
  goOn: () => void;
}) => (
  <div className="flex flex-wrap justify-end gap-2">
    {at > 0 ? (
      <Button variant="ghost" size="sm" disabled={isSending} onClick={goBack}>
        <ArrowLeft aria-hidden data-icon="inline-start" />
        Back
      </Button>
    ) : null}
    {at === count - 1 ? (
      <PendingButton icon={Send} size="sm" pending={isSending} disabled={isMissing} onClick={goOn}>
        {count > 1 ? "Send answers" : "Send answer"}
      </PendingButton>
    ) : (
      <Button size="sm" disabled={!isAnswered} onClick={goOn}>
        <ArrowRight aria-hidden data-icon="inline-start" />
        Next
      </Button>
    )}
  </div>
);

import type { RequestContent } from "@company/shared";
import { ArrowLeft, ArrowRight, Send } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { choiceOf } from "@/features/requests/model/requests";
import { useOnce } from "@/hooks/use-once";

type Asked = Extract<RequestContent, { kind: "questions" }>["questions"];
/** What someone answered so far, and the question they are at. */
export interface AnswerDraft {
  at: number;
  /** A typed answer can read like a choice on the way, so each says which it is. */
  answers: Array<{ text: string; isOwn: boolean }>;
}
export const noAnswers: AnswerDraft = { at: 0, answers: [] };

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
  const once = useOnce();
  const sendOnce = (texts: Array<string>) =>
    once(() => {
      send(texts);
    });
  const name = useId();
  const asked = useRef<HTMLDivElement>(null);
  const shown = useRef(at);
  useEffect(() => {
    // The next question is read out, and its keys work at once.
    if (shown.current !== at) {
      shown.current = at;
      asked.current?.focus();
    }
  }, [at]);
  const current = questions[at];
  if (!current) {
    return null;
  }
  const { question, choices } = current;
  const answer = answers[at] ?? { text: "", isOwn: true };
  const isLast = at === questions.length - 1;
  const isMissing = questions.some((_, index) => !answers[index]?.text.trim());
  const withAnswer = (next: typeof answer) =>
    questions.map((_, index) =>
      index === at ? next : (answers[index] ?? { text: "", isOwn: true }),
    );
  const go = (to: number, next = answers) => {
    setDraft({ at: to, answers: next });
  };
  const choose = (choice: string) => {
    if (isSending) {
      return;
    }
    const next = withAnswer({ text: choice, isOwn: false });
    if (questions.length === 1) {
      sendOnce([choice]);
    } else {
      go(isLast ? at : at + 1, next);
    }
  };
  const goOn = () => {
    if (isSending || !answer.text.trim()) {
      return;
    }
    if (!isLast) {
      go(at + 1);
    } else if (!isMissing) {
      sendOnce(answers.map(({ text }) => text.trim()));
    }
  };
  return (
    <div
      ref={asked}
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
        {questions.length > 1 ? (
          <span className="block text-xs font-normal text-muted-foreground">
            Question {at + 1} of {questions.length}
          </span>
        ) : null}
        {question}
      </p>
      {choices.length > 0 ? (
        <ul className="grid gap-1.5">
          {choices.map((choice, index) => (
            <li key={index}>
              <Button
                variant="outline"
                aria-pressed={
                  questions.length > 1 ? !answer.isOwn && answer.text === choice : undefined
                }
                className="h-auto w-full justify-start gap-3 py-2 text-left wrap-anywhere whitespace-normal aria-pressed:border-foreground/40 aria-pressed:bg-muted"
                disabled={isSending}
                focusableWhenDisabled
                onClick={() => {
                  choose(choice);
                }}
              >
                <Kbd aria-hidden className="pointer-coarse:hidden">
                  {index + 1}
                </Kbd>
                <span className="min-w-0">{choice}</span>
                {/* Agents are told to put the choice they recommend first. */}
                {index === 0 ? (
                  <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">
                    Recommended
                  </span>
                ) : null}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Textarea
        aria-label={choices.length > 0 ? "Your own answer" : "Your answer"}
        placeholder={choices.length > 0 ? "Or write your own answer" : "Write your answer"}
        rows={1}
        className="max-h-60 min-h-9 resize-none"
        value={answer.isOwn ? answer.text : ""}
        readOnly={isSending}
        onChange={({ target }) => {
          go(at, withAnswer({ text: target.value, isOwn: true }));
        }}
        onKeyDown={(event) => {
          // A digit in here is text, not a choice.
          event.stopPropagation();
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!event.repeat) {
              goOn();
            }
          }
        }}
      />
      <div className="flex flex-wrap justify-end gap-2">
        {at > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={isSending}
            onClick={() => {
              go(at - 1);
            }}
          >
            <ArrowLeft aria-hidden data-icon="inline-start" />
            Back
          </Button>
        ) : null}
        {isLast ? (
          <PendingButton
            icon={Send}
            size="sm"
            pending={isSending}
            disabled={isMissing}
            onClick={goOn}
          >
            {questions.length > 1 ? "Send answers" : "Send answer"}
          </PendingButton>
        ) : (
          <Button size="sm" disabled={!answer.text.trim()} onClick={goOn}>
            <ArrowRight aria-hidden data-icon="inline-start" />
            Next
          </Button>
        )}
      </div>
    </div>
  );
}
